import { useState, type FormEvent } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { categories, type Category } from "./marketData";
import { makeObservation, type ObservationInput } from "./marketMath";

const iranDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export default function ObservationDialog({ onClose, onSave, initialCategory }: {
  onClose: () => void;
  onSave: (input: ObservationInput) => void;
  initialCategory: Category;
}) {
  const [values, setValues] = useState<ObservationInput>({
    brand: "", name: "", category: initialCategory, grams: "", bags: "", price: "", source: "", date: iranDate(),
    origin: "", ingredients: "", package: "", rating: "", count: "", kind: "offer",
  });
  const [error, setError] = useState("");
  const input = (key: keyof ObservationInput, label: string, required = false, numeric = false) => (
    <TextField size="small" key={key} label={label} required={required} value={values[key]}
      slotProps={{ htmlInput: { inputMode: numeric ? "decimal" : "text", maxLength: key === "source" ? 600 : 250 } }}
      onChange={(event) => setValues({ ...values, [key]: event.target.value })} />
  );

  function save(event: FormEvent) {
    event.preventDefault();
    try {
      makeObservation(values, "validation");
      onSave(values);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "مشاهده ذخیره نشد.");
    }
  }

  return <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
    <form onSubmit={save}>
      <DialogTitle>ثبت مشاهدهٔ بازار ایران</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>مشاهده در همین مرورگر ذخیره می‌شود. برای ثبت قیمت از نشانی مستقیم کالا یا ثبت مستند قیمت استفاده کنید.</Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Stack gap={1.5}>
          {input("brand", "نام برند", true)}
          {input("name", "نام محصول", true)}
          <TextField select size="small" label="گروه محصول" value={values.category} onChange={(event) => setValues({ ...values, category: event.target.value as Category })}>
            {Object.entries(categories).map(([id, name]) => <MenuItem key={id} value={id}>{name}</MenuItem>)}
          </TextField>
          {input("grams", "وزن خالص (گرم)", !["teabag", "herbal-bag"].includes(values.category), true)}
          {["teabag", "herbal-bag"].includes(values.category) && input("bags", "تعداد کیسه", false, true)}
          {input("price", "قیمت بسته (تومان)", true, true)}
          <TextField select size="small" label="نوع قیمت" value={values.kind} onChange={(event) => setValues({ ...values, kind: event.target.value as ObservationInput["kind"] })}>
            <MenuItem value="offer">پیشنهاد فروشنده</MenuItem><MenuItem value="from">کف قیمت مشاهده‌شده</MenuItem>
          </TextField>
          {input("source", "نشانی HTTPS منبع", true)}
          <TextField type="date" label="تاریخ مشاهده (میلادی)" required size="small" value={values.date} slotProps={{ inputLabel: { shrink: true } }}
            onChange={(event) => setValues({ ...values, date: event.target.value })} />
          {input("origin", "مبدأ اعلام‌شدهٔ مادهٔ اولیه")}
          {input("ingredients", "ترکیبات اعلام‌شده")}
          {input("package", "نوع بسته‌بندی")}
          {input("rating", "امتیاز خریداران از ۵", false, true)}
          {input("count", "تعداد امتیازها", false, true)}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>لغو</Button><Button type="submit" variant="contained">ثبت مشاهده</Button></DialogActions>
    </form>
  </Dialog>;
}
