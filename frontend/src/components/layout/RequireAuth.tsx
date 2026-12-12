import { Navigate, Outlet } from "react-router-dom";
import { useEffect } from "react";
import { useAuthStore, type AuthUser } from "../../app/store/authStore";
import { apiClient } from "../../lib/api/client";

export default function RequireAuth() {
  const token = useAuthStore((s) => s.token);
  useEffect(() => {
    if (!token) return;
    const refresh = () => {
      void apiClient.get<AuthUser>("/auth/me")
        .then(({ data }) => useAuthStore.getState().updateUser(token, data))
        .catch(() => undefined);
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [token]);
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}
