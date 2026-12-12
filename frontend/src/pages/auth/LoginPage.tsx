import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, IconButton, InputAdornment, Paper, TextField, Typography } from "@mui/material";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { apiClient } from "../../lib/api/client";
import { useAuthStore } from "../../app/store/authStore";
import { useThemeModeStore } from "../../app/store/themeModeStore";
import { brandGrey, surface } from "../../app/theme/palette";
import BrandWordmark from "../../components/brand/BrandWordmark";

export default function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((state) => state.setSession);
  const mode = useThemeModeStore((state) => state.mode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { data } = await apiClient.post("/auth/login", { username, password });
      setSession(data.token, data.user);
      navigate("/", { replace: true });
    } catch {
      setError("نام کاربری یا رمز عبور اشتباه است");
    } finally {
      setLoading(false);
    }
  }

  const logoTone = mode === "dark" ? "light" : "dark";

  return (
    <Box
      sx={{
        minHeight: "100vh",
        position: "relative",
        overflow: "hidden",
        display: "grid",
        placeItems: "center",
        p: { xs: 2, sm: 3 },
        background: mode === "dark"
          ? "radial-gradient(circle at 55% 50%, rgba(0,96,96,0.14), rgba(0,0,0,0) 42%), #000"
          : "radial-gradient(circle at 55% 50%, rgba(0,96,96,0.08), rgba(255,255,255,0) 44%), #f7fbfa",
      }}
    >
      <Box sx={{ position: "relative", zIndex: 1, width: "100%", maxWidth: 980, display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(340px, 1fr) minmax(360px, 420px)" }, alignItems: "center", gap: { xs: 2.5, md: 5 }, direction: "ltr" }}>
        <Box sx={{ minWidth: 0, display: "grid", placeItems: "center", py: { xs: 1, md: 4 } }}>
          <BrandWordmark
            tone={logoTone}
            sx={{
              width: { xs: 280, sm: 380, md: 460 },
              maxWidth: "100%",
              height: { xs: 70, sm: 92, md: 116 },
              filter: mode === "dark" ? "drop-shadow(0 0 28px rgba(75,201,192,0.2))" : "drop-shadow(0 12px 24px rgba(0,96,96,0.12))",
            }}
          />
        </Box>

        <Paper
          elevation={0}
          sx={{
          width: "100%",
          maxWidth: 420,
          p: { xs: 3, sm: 4.5 },
          borderRadius: 3,
          backgroundColor: mode === "dark" ? "rgba(2, 16, 16, 0.82)" : "rgba(255, 255, 255, 0.86)",
          backdropFilter: "blur(18px) saturate(125%)",
          WebkitBackdropFilter: "blur(18px) saturate(125%)",
          border: "1px solid",
          borderColor: mode === "dark" ? "rgba(75,201,192,0.3)" : "rgba(0,96,96,0.24)",
          boxShadow: mode === "dark"
            ? "0 28px 80px rgba(0,0,0,0.62), 0 0 0 1px rgba(75,201,192,0.05) inset"
            : "0 24px 70px rgba(0,64,64,0.13), 0 1px 0 rgba(255,255,255,0.75) inset",
          textAlign: "center",
          direction: "rtl",
          }}
        >
          <Typography variant="h5" sx={{ mb: 1, fontWeight: 900 }}>
            ورود به هوش مدیریتی
          </Typography>
          <Typography variant="body2" sx={{ color: brandGrey, mb: 3.5, lineHeight: 1.9 }}>
            تصمیم‌گیری بر پایه داده‌های یکپارچه تیشاپ
          </Typography>

        <Box component="form" onSubmit={handleSubmit} sx={{ display: "flex", flexDirection: "column", gap: 2.25 }}>
          <TextField label="نام کاربری" value={username} onChange={(event) => setUsername(event.target.value)} autoFocus fullWidth />
          <TextField
            label="رمز عبور"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            fullWidth
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton onClick={() => setShowPassword((value) => !value)} edge="end" size="small" aria-label="نمایش رمز عبور">
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
          {error && <Alert severity="error">{error}</Alert>}
          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={loading || !username || !password}
            dir="rtl"
            sx={{ gap: 1, mt: 0.75, py: 1.35, borderRadius: 2, border: "1px solid", borderColor: surface.borderStrong, fontWeight: 900 }}
          >
            <span>{loading ? "در حال ورود…" : "ورود"}</span>
            <LogIn size={18} aria-hidden="true" />
          </Button>
        </Box>
        </Paper>
      </Box>
    </Box>
  );
}
