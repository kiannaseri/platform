import { Navigate, Outlet } from "react-router-dom";
import { useAuthStore } from "../../app/store/authStore";
import { Alert } from "@mui/material";

export default function RequirePermission({ permission }: { permission: string }) {
  const allowed = useAuthStore((state) => state.user?.permissions.includes(permission) ?? false);
  if (allowed) return <Outlet />;
  if (permission === "dashboard:read") return <Alert severity="info">این حساب به داشبورد و گزارش‌ها دسترسی ندارد.</Alert>;
  return <Navigate to="/" replace />;
}
