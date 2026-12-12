import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { AppRole } from "../security/authorization";
import { canReadPnl } from "../security/analyticsAccess";
import type { AnalyticsPresentation, AnalyticsWidget } from "./presentation";

const TABLES = ["sales_lines", "targets", "club_lines", "club_invoices", "receivables", "pnl_summary", "pnl_detail"] as const;
const GRAINS: Record<string,string> = {
  sales_lines:"ردیف کالا در فاکتور فروش؛ تعداد=qty، خالص فروش=net_amount",
  targets:"هدف نوع/مسئول/گروه کالا/سال/ماه؛ عملکرد باید جدا از sales_lines محاسبه شود",
  club_lines:"ردیف کالا؛ امتیاز و اعتبار و LRFM ممکن است snapshot تکرارشده مشتری باشند، جمع ساده آن‌ها قابل اتکا نیست؛ ابتدا برای هر customer_code مقدار MAX یا آخرین snapshot را بررسی کن",
  club_invoices:"فاکتور یکتای باشگاه؛ invoice_key کلید مرکب است، شماره فاکتور تنها کافی نیست",
  receivables:"فاکتور طلب؛ مانده=amount_unpaid، وصول=amount_paid، مبنا=invoice_net_amount",
  pnl_summary:"قلم صورت کلی در هر ماه؛ حتماً item_key یا item را فیلتر کن؛ جمع همزمان زیرجمع‌ها و هزینه‌ها معنی مالی ندارد؛ profit_before_tax زیرجمع است",
  pnl_detail:"ردیف سود تخصیص‌یافته کالا/فرد؛ سود ویژه=net_profit؛ جایگزین سود کلی pnl_summary نیست",
};
const PRIVATE_COLUMNS = new Set(["mobile","birth_date_jalali"]);
type Column = {name:string;type:string};
function detailColumns(db: Database.Database, table: string): Column[] {
  return (db.prepare("PRAGMA main.table_info(" + table + "_source_details)").all() as Column[])
    .filter(field => field.name !== "source_rowid");
}
function columns(db: Database.Database, table: string): Column[] {
  if (!TABLES.includes(table as typeof TABLES[number])) throw new Error("unknown-dataset");
  return [...db.prepare("PRAGMA table_info(" + table + ")").all() as Column[], ...detailColumns(db, table)]
    .filter(column => !PRIVATE_COLUMNS.has(column.name));
}
function permitted(table:string,role:AppRole) { return TABLES.includes(table as typeof TABLES[number]) && (canReadPnl(role)||!table.startsWith("pnl_")); }
function version(db:Database.Database):string|null {
  return (db.prepare("SELECT value FROM meta WHERE key='built_at_iso'").get() as {value:string}|undefined)?.value ?? null;
}
export function liveDataInventory(db:Database.Database,role:AppRole,allowlist?:readonly string[]) {
  const datasets=TABLES.filter(table=>permitted(table,role)&&(!allowlist||allowlist.includes(table))).flatMap(id=>{
    const fields=columns(db,id);if(!fields.length)return [];
    const rows=(db.prepare(`SELECT COUNT(*) n FROM ${id}`).get() as {n:number}).n;
    const periods=fields.some(c=>c.name==='year_jalali') ? db.prepare(`SELECT year_jalali AS year,month_num AS month,COUNT(*) AS rows FROM ${id} GROUP BY year_jalali,month_num ORDER BY year_jalali DESC,month_num DESC LIMIT 48`).all():[];
    const sourceFiles=(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='record_provenance'").get())
      ? db.prepare("SELECT DISTINCT file_name,sheet_name FROM record_provenance WHERE table_name=? LIMIT 12").all(id):[];
    return [{id,rows,grain:GRAINS[id],columns:fields,periods,sourceFiles,...(id==='pnl_summary'?{statementItems:db.prepare("SELECT DISTINCT item_key,item,category FROM pnl_summary ORDER BY item_key,item LIMIT 200").all()}: {})}];
  });
  return {ok:true,dataVersion:version(db),datasets,caveats:["این فهرست از داده منتشرشده همین درخواست ساخته شده؛ مسیر فایل یا کاتالوگ ثابت اثبات وجود رکورد نیست.","ستون‌های Excel که وارد مدل منتشرشده نشده‌اند در این ابزار قابل محاسبه نیستند؛ نبود ستون را با نبود فایل اشتباه نگیر."]};
}
type ObjectValue=Record<string,unknown>;
function obj(value:unknown):ObjectValue {if(!value||typeof value!=='object'||Array.isArray(value))throw Error('invalid-object');return value as ObjectValue;}
function array(value:unknown,max:number):unknown[] {if(!Array.isArray(value)||value.length>max)throw Error('invalid-list');return value;}
export function queryLiveDataset(db:Database.Database,role:AppRole,input:unknown,allowlist?:readonly string[]) {
  const plan=obj(input),table=String(plan.dataset??'');
  if(!permitted(table,role)||allowlist&&!allowlist.includes(table))throw Error('forbidden-or-unknown-dataset');
  const fields=columns(db,table),names=new Set(fields.map(c=>c.name)),numbers=new Set(fields.filter(c=>/REAL|INT|NUM|FLOAT|DOUBLE/i.test(c.type)).map(c=>c.name));
  const field=(value:unknown,numeric=false)=>{if(typeof value!=='string'||!(numeric?numbers:names).has(value))throw Error('unknown-or-nonnumeric-column');return value;};
  const extra = detailColumns(db, table);
  const source = extra.length ? "(SELECT base.*, " + extra.map(field => "detail." + field.name).join(",")
    + " FROM " + table + " AS base LEFT JOIN main." + table + "_source_details AS detail ON detail.source_rowid=base.rowid)" : table;
  const dims=array(plan.dimensions??[],2).map(value=>field(value));
  if(new Set(dims).size!==dims.length)throw Error('duplicate-dimensions');
  const params:Record<string,string|number>={},where:string[]=[];
  const bind=(value:unknown)=>{if((typeof value!=='string'&&typeof value!=='number')||(typeof value==='number'&&!Number.isFinite(value))||String(value).length>240)throw Error('invalid-filter-value');const key=`p${Object.keys(params).length}`;params[key]=value;return `@${key}`;};
  for(const value of array(plan.filters??[],16)){
    const filter=obj(value),column=field(filter.column),op=filter.operator;
    if(op==='in'||op==='not_in') {
      const values=array(filter.value,50);if(!values.length)throw Error('empty-filter');
      where.push(`${column} ${op==='in'?'IN':'NOT IN'} (${values.map(bind).join(',')})`);
    } else if(op==='contains') {
      if(typeof filter.value!=='string')throw Error('invalid-contains');
      const pattern=`%${filter.value.replace(/\\/g,'\\\\').replace(/%/g,'\\%').replace(/_/g,'\\_')}%`;
      where.push(`${column} LIKE ${bind(pattern)} ESCAPE '\\'`);
    } else {
      const operators:Record<string,string>={eq:'=',ne:'<>',gt:'>',gte:'>=',lt:'<',lte:'<='};
      if(typeof op!=='string'||!operators[op])throw Error('unknown-operator');
      where.push(`${column} ${operators[op]} ${bind(filter.value)}`);
    }
  }
  if(plan.relativePeriod!=null){
    if(!['latest','previous'].includes(String(plan.relativePeriod))||!names.has('year_jalali')||!names.has('month_num'))throw Error('invalid-relative-period');
    // Scope the reference period to the requested population, not another dataset.
    const last=db.prepare(`SELECT MAX(year_jalali*12+month_num) seq FROM ${source} ${where.length?'WHERE '+where.join(' AND '):''}`).get(params) as {seq:number|null};
    if(last.seq!==null)where.push(`year_jalali*12+month_num=${bind(last.seq-(plan.relativePeriod==='previous'?1:0))}`);
  }
  const aliases=new Set<string>();
  const measures=array(plan.measures,8).map(raw=>{
    const measure=obj(raw),alias=String(measure.alias??'');
    if(!/^[a-z][a-z0-9_]{0,39}$/i.test(alias)||aliases.has(alias)||dims.includes(alias)||alias==='record_count')throw Error('invalid-measure-alias');aliases.add(alias);
    let expression:string;const op=measure.operation;
    const balances=['points_earned','points_used','credit_earned','credit_used','frequency','monetary_value','relationship_length_days','recency_days'];
    if(table==='club_lines'&&!["max","min","count","count_distinct"].includes(String(op))&&[measure.column,measure.denominator,measure.weight].some(column=>balances.includes(String(column))))throw Error('customer-snapshot-required: use query_business_data for club.points/club.credit_used or get_operational_report for club balances; do not sum repeated item rows');
    if (table === "receivables" && ["sum", "avg", "weighted_avg", "ratio"].includes(String(op))
      && [measure.column, measure.weight, measure.denominator].includes("customer_debt_snapshot")) throw Error("customer-debt-snapshot-is-not-additive");
    if(op==='count')expression='COUNT(*)';
    else if(op==='count_distinct')expression=`COUNT(DISTINCT ${field(measure.column)})`;
    else if(['sum','avg','min','max'].includes(String(op)))expression=`${String(op).toUpperCase()}(${field(measure.column,true)})`;
    else if(op==='weighted_avg'){const column=field(measure.column,true),weight=field(measure.weight,true);expression=`SUM(${column}*${weight})*1.0/NULLIF(SUM(${weight}),0)`;}
    else if(op==='ratio'){const numerator=field(measure.column,true),denominator=field(measure.denominator,true),scale=measure.scale??1;if(scale!==1&&scale!==100)throw Error('invalid-ratio-scale');expression=`SUM(${numerator})*${scale}.0/NULLIF(SUM(${denominator}),0)`;}
    else throw Error('unknown-measure-operation');
    if(measure.unit!=null&&!['rial','count','percent'].includes(String(measure.unit)))throw Error('invalid-unit');
    const unit=(measure.unit??(/amount|sales|profit|credit|cost|rial/.test(String(measure.column))?'rial':'count')) as 'rial'|'count'|'percent';
    return {alias,expression,unit};
  });
  if(!measures.length)throw Error('measure-required');
  const limit=plan.limit??30;if(!Number.isInteger(limit)||Number(limit)<1||Number(limit)>100)throw Error('invalid-limit');
  const sort=plan.orderBy==null?null:obj(plan.orderBy);
  if(sort&&(!aliases.has(String(sort.field))&&!dims.includes(String(sort.field))||!['asc','desc'].includes(String(sort.direction))))throw Error('invalid-sort');
  const predicate=where.length?'WHERE '+where.join(' AND '):'';
  const sql=`SELECT ${[...dims,...measures.map(m=>`${m.expression} AS ${m.alias}`),'COUNT(*) AS record_count'].join(',')} FROM ${source} ${predicate} ${dims.length?'GROUP BY '+dims.join(','):''} ${sort?'ORDER BY '+String(sort.field)+' '+String(sort.direction).toUpperCase():dims.length?'ORDER BY '+dims.join(','):''} LIMIT ${limit}`;
  const recordCount=(db.prepare(`SELECT COUNT(*) n FROM ${source} ${predicate}`).get(params) as {n:number}).n;
  const rows=db.prepare(sql).all(params) as Record<string,string|number|null>[];
  const dataVersion=version(db),generatedAt=new Date().toISOString();
  const chart = ["line", "bar", "donut", "none"].includes(String(plan.chart)) ? String(plan.chart) : null;
  const title=typeof plan.title==='string'?plan.title.slice(0,120):'پرس‌وجوی داده فعال';
  const summary=recordCount?`${title}: ${rows.slice(0,8).map(row=>[...dims.map(c=>String(row[c]??'—')),...measures.map(m=>`${m.alias}: ${row[m.alias]===null?'تعریف‌نشده':Number(row[m.alias]).toLocaleString('fa-IR',{maximumFractionDigits:m.unit==='percent'?2:0})}`)].join(' — ')).join('؛ ')}`:'برای فیلتر اجراشده رکوردی ثبت نشده؛ این نتیجه به معنی نبود کل منبع نیست.';
  const widgets:AnalyticsWidget[]=[{type:'table',title,columns:[...dims.map(key=>({key,label:key,unit:'text' as const})),...measures.map(m=>({key:m.alias,label:m.alias,unit:m.unit})),{key:'record_count',label:'ردیف مؤثر',unit:'count'}],rows}];
  if(!dims.length&&recordCount)widgets.unshift(...measures.filter(m=>rows[0]?.[m.alias]!==null).map(m=>({type:'kpi' as const,metricId:`live.${table}.${m.alias}`,title:m.alias,value:Number(rows[0]?.[m.alias]),unit:m.unit})));
  const series = measures.filter(m => rows.every(row => row[m.alias] !== null)).map(m => ({
    metricId: "live." + table + "." + m.alias, name: m.alias, values: rows.map(row => Number(row[m.alias])), unit: m.unit,
  }));
  const timeSeries = dims.length > 0 && dims.every(column => ["year_jalali", "month_num", "invoice_date_jalali", "period_date", "month_seq"].includes(column));
  const composition = series.length === 1 && series[0].unit !== "percent" && series[0].values.every(value => value >= 0)
    && series[0].values.some(value => value > 0) && rows.length <= 12 && recordCount === rows.reduce((sum, row) => sum + Number(row.record_count), 0);
  const chartType = chart === "donut" && composition ? "donut" : chart === "line" || (chart === null && timeSeries) ? "line" : "bar";
  if (chart !== "none" && dims.length && rows.length > 1 && series.length) widgets.push({
    type: "chart", chartType, title, labels: rows.map(row => dims.map(c => String(row[c] ?? "—")).join(" / ")), series,
  });
  const caveats=[GRAINS[table],`داده از ${table} و نسخه ${dataVersion??'نامشخص'} خوانده شد؛ نمایش حداکثر ${limit} گروه است.`,"این ابزار فقط مدل منتشرشده را می‌خواند؛ هیچ فایل یا داده‌ای تغییر نکرد."];
  if(table==='pnl_detail'){
    const quality=db.prepare("SELECT value FROM meta WHERE key='pnl_detail_reconciliation'").get() as {value:string}|undefined;
    if(quality)try{for(const warning of JSON.parse(quality.value))caveats.push(String(warning.message));}catch{/* Do not treat malformed metadata as verified evidence. */}
  }
  const presentation:AnalyticsPresentation={id:randomUUID(),topic:table.startsWith('pnl')?'pnl':table==='receivables'?'receivables':'sales',title,summary,generatedAt,sourceLabel:`management.db / ${table}`,executionRecipe:{kind:'query',question:title,plan:{...plan,kind:'live-query'}},appliedContext:{period:plan.relativePeriod?String(plan.relativePeriod):'دوره و فیلترهای صریح در شواهد SQL ثبت شده‌اند',filters:where,dataVersion},widgets,explainability:{method:'deterministic-metrics',evidence:measures.map(m=>({metricId:`live.${table}.${m.alias}`,label:m.alias,definition:GRAINS[table],formula:sql+'\nparams='+JSON.stringify(params),source:`management.db / ${table}`,asOf:generatedAt})),caveats}};
  return {ok:true,dataVersion,dataset:table,recordCount,rows,sql,params,grain:GRAINS[table],caveats,presentation,reply:summary};
}
