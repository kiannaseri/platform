import { useState } from "react";
import { Alert, Box, Chip, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from "@mui/material";
import { formatInt } from "../../lib/format";
import { competitors, segments, teaShopBrand, type Segment } from "./iranMarket";
import { categories, channels, type MarketProduct } from "./marketData";
import { normalizeMarketText } from "./marketMath";
import type { WatchItem } from "./MarketWatch";
import { responsiveTableLayout } from "../../components/common/responsiveTableLayout";

type Sort = "presence" | "feedback" | "score";
const scoreFormat = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });
const displayDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeZone: "Asia/Tehran" });
const number = (value: number | null) => value === null ? "—" : formatInt(value);
function sum(values: (number | null)[]) {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((total, value) => total + value, 0) : null;
}

export default function BrandAudiencePanel({ products, monitored, onProduct }: {
  products: MarketProduct[]; monitored: Map<string, WatchItem>; onProduct: (product: MarketProduct) => void;
}) {
  const [segment, setSegment] = useState<Segment | "all">("all");
  const [seller, setSeller] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("presence");
  const productRows = products.filter(({ personal }) => !personal);
  const names = [teaShopBrand, ...competitors.map(({ brand }) => brand)];
  const sellerName = (row: MarketProduct) => row.seller ?? channels[row.channel];
  const sellers = [...new Set(productRows.filter(({ channel }) => channel !== "brand").map(sellerName))];
  const audited = productRows.filter(({ id }) => monitored.get(id)?.audience);
  const profiles = names.flatMap((brand) => {
    const rival = competitors.find((entry) => entry.brand === brand);
    if (segment !== "all" && (rival?.segment ?? "horeca") !== segment) return [];
    if (!normalizeMarketText(brand).includes(normalizeMarketText(search))) return [];
    const portfolio = productRows.filter((row) => row.brand === brand && (seller === "all" || seller === sellerName(row)));
    if (seller !== "all" && !portfolio.length) return [];
    const outlets = [...new Set(portfolio.filter(({ channel }) => channel !== "brand").map(sellerName))];
    const measured = portfolio.flatMap((row) => {
      const state = monitored.get(row.id);
      return state?.audience ? [{ row, state, sample: state.audience }] : [];
    });
    const scored = measured.flatMap(({ sample }) => sample.score !== null && (sample.ratingCount ?? sample.reviewCount ?? 0) > 0
      ? [{ score: sample.score, weight: sample.ratingCount ?? sample.reviewCount! }] : []);
    const voteWeight = scored.reduce((total, result) => total + result.weight, 0);
    const score = voteWeight ? scored.reduce((total, result) => total + result.score * result.weight, 0) / voteWeight : null;
    const archived = portfolio.filter((row) => row.rating && !monitored.get(row.id)?.audience);
    const countChange = sum(measured.map(({ state, sample }) => sample.reviewCount != null && state.previousAudience?.reviewCount != null
      ? sample.reviewCount - state.previousAudience.reviewCount : null));
    const latest = measured.map(({ sample }) => sample.checkedAt).sort().at(-1);
    return [{
      brand, rival, outlets, portfolio, measured, archived, score, voteWeight, countChange, latest,
      ratings: sum(measured.map(({ sample }) => sample.ratingCount)),
      reviews: sum(measured.map(({ sample }) => sample.reviewCount)),
    }];
  });
  const priority = (row: (typeof profiles)[number]) => sort === "score" ? row.score ?? -1 : sort === "feedback"
    ? row.reviews ?? -1 : row.outlets.length;
  profiles.sort((a, b) => priority(b) - priority(a) || a.brand.localeCompare(b.brand, "fa"));

  return <Stack gap={1.5}>
    <Alert severity="info">جایگاه برند از عرضهٔ مستند در ایران، دستهٔ کالا و بازخورد منتشرشده خوانده می‌شود. در این نما قیمت دخالتی در مرتب‌سازی ندارد. پوشش فروشگاه‌های نمونه معادل سهم بازار ایران نیست.</Alert>
    <Paper sx={{ p: 2 }}>
      <Stack direction={{ xs: "column", md: "row" }} gap={1.25}>
        <TextField size="small" label="جست‌وجوی برند" value={search} onChange={(e) => setSearch(e.target.value)} />
        <TextField select size="small" label="حوزهٔ رقابت" value={segment} onChange={(e) => setSegment(e.target.value as Segment | "all")} sx={{ minWidth: { md: 200 } }}>
          <MenuItem value="all">همهٔ حوزه‌ها</MenuItem>{Object.entries(segments).map(([id, label]) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="کانال عرضه" value={seller} onChange={(e) => setSeller(e.target.value)} sx={{ minWidth: { md: 155 } }}>
          <MenuItem value="all">همهٔ کانال‌ها</MenuItem>{sellers.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="ترتیب مقایسه" value={sort} onChange={(e) => setSort(e.target.value as Sort)} sx={{ minWidth: { md: 180 } }}>
          <MenuItem value="presence">حضور در کانال‌های نمونه</MenuItem><MenuItem value="feedback">تعداد نقد منتشرشده</MenuItem><MenuItem value="score">رضایت گزارش‌شده</MenuItem>
        </TextField>
      </Stack>
      <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mt: 1.5 }}>
        <Chip label={`برند در فیلتر · ${formatInt(profiles.length)}`} />
        <Chip label={`صفحهٔ محصول بررسی‌شده · ${formatInt(audited.length)}`} />
        <Chip label={`برند با امتیاز روزانه در فیلتر · ${formatInt(profiles.filter(({ score }) => score !== null).length)}`} />
      </Stack>
    </Paper>
    <TableContainer component={Paper}>
      <Table size="small" role="table" sx={responsiveTableLayout} aria-label="بازخورد و جایگاه برندها">
        <TableHead><TableRow><TableCell>برند و حوزه</TableCell><TableCell>حضور مستند در ایران</TableCell><TableCell>رضایت از ۵</TableCell><TableCell>تعامل منتشرشده</TableCell><TableCell>اطلاعات و خدمات صفحه</TableCell><TableCell>تاریخ و ریزشواهد</TableCell></TableRow></TableHead>
        <TableBody role="rowgroup">{profiles.map(({ brand, rival, outlets, portfolio, measured, archived, score, voteWeight, latest, ratings, reviews, countChange }) => {
          const photos = measured.filter(({ sample }) => sample.hasImage).length;
          const descriptions = measured.filter(({ sample }) => sample.hasDescription).length;
          const policies = measured.filter(({ sample }) => sample.hasReturnPolicy).length;
          const evidence = measured.map(({ row }) => row).concat(archived).slice(0, 3);
          return <TableRow key={brand} role="row" hover>
            <TableCell data-wide role="cell"><Typography fontWeight={800}>{brand}</Typography><Typography variant="caption" color="text.secondary">{brand === teaShopBrand ? "برند مبنا" : rival && segments[rival.segment]}</Typography></TableCell>
            <TableCell data-label="حضور مستند در ایران" role="cell">{outlets.length ? outlets.join("، ") : "فروشندهٔ قابل شمارش در نمونه ثبت نشده"}<Typography component="div" variant="caption" color="text.secondary">{portfolio.length ? [...new Set(portfolio.map(({ category }) => categories[category]))].join("، ") : rival?.position}</Typography></TableCell>
            <TableCell data-label="رضایت از ۵" role="cell">{score === null ? "شاهد کافی نیست" : `${scoreFormat.format(score)} از ۵`}
              {score !== null && <Typography component="div" variant="caption">{formatInt(voteWeight)} رأی یا نقد مبنا</Typography>}
              {score === null && archived.length > 0 && <Typography component="div" variant="caption">بازخورد آرشیوی در جزئیات</Typography>}
            </TableCell>
            <TableCell data-label="تعامل منتشرشده" role="cell"><Box>امتیازها · {number(ratings)}</Box><Box>نقدهای ثبت‌شده · {number(reviews)}</Box>
              {countChange !== null && <Typography component="div" variant="caption">تغییر نسبت به مشاهدهٔ قبلی · {formatInt(countChange)}</Typography>}</TableCell>
            <TableCell data-label="اطلاعات و خدمات صفحه" role="cell">{measured.length ? <><Box>تصویر {formatInt(photos)} از {formatInt(measured.length)} · توضیح {formatInt(descriptions)} از {formatInt(measured.length)}</Box>
              <Typography component="div" variant="caption">{policies ? `سیاست مرجوعی ساختاریافته در ${formatInt(policies)} صفحه` : "سیاست مرجوعی در دادهٔ ماشینی مشاهده نشد"}</Typography></> : "منتظر شواهد قابل بررسی"}</TableCell>
            <TableCell data-label="تاریخ و ریزشواهد" data-wide role="cell">{latest && <Typography component="div" variant="caption">{displayDate.format(new Date(latest))}</Typography>}
              {evidence.map((row) => <Typography key={row.id} component="button" type="button" variant="caption" color="primary.light" onClick={() => onProduct(row)}
                sx={{ display: "block", cursor: "pointer", background: "none", border: 0, textAlign: "start", px: 0, textDecoration: "underline" }}>{row.name}</Typography>)}
            </TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </TableContainer>
    {!profiles.length && <Alert severity="info">برندی با این فیلتر پیدا نشد.</Alert>}
    <Typography variant="caption" color="text.secondary">
      رضایت از میانگین امتیاز محصولات، با وزن تعداد امتیازهای ثبت‌شده یا تعداد نقد به‌عنوان جانشین گزارش‌شده به دست می‌آید. نقد و امتیاز در ستون تعامل جدا هستند و جمع آن‌ها تعداد افراد یکتا را نشان نمی‌دهد. تصویر، توضیح و مرجوعی، شواهد صفحهٔ فروشنده‌اند. برای سنجش رفتار پاسخ‌گویی برند و محبوبیت ملی، دادهٔ مستقل یا نظرسنجی لازم است.
    </Typography>
  </Stack>;
}
