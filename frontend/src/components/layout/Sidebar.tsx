import { Backdrop, Box, Fade, List, ListItemButton, ListItemIcon, ListItemText, Modal, Typography } from "@mui/material";
import { CacheProvider } from "@emotion/react";
import { NavLink } from "react-router-dom";
import { menuItems } from "../../app/menuConfig";
import { surface, glassBlur, brand, brandGrey } from "../../app/theme/palette";
import { plainCache } from "../../app/theme/plainCache";
import { useAuthStore } from "../../app/store/authStore";
import BrandWordmark from "../brand/BrandWordmark";

export const SIDEBAR_WIDTH = 264;

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const permissions = useAuthStore((state) => state.user?.permissions ?? []);
  return (
    <>
      <Box sx={{ px: 3, mb: 4 }}>
        <BrandWordmark tone="light" sx={{ width: 150, height: 32 }} />
        <Box>
          <Typography variant="caption" sx={{ color: brandGrey, display: "block", mt: 0.75 }}>
            هوش مدیریتی Mindway
          </Typography>
        </Box>
      </Box>

      <List
        sx={{
          px: 1.5,
          display: "flex",
          flexDirection: "column",
          gap: 0.5,
          flex: "1 1 auto",
          minHeight: 0,
          overflowY: "auto",
        }}
      >
        {menuItems.filter((item) => !item.requiredPermission || permissions.includes(item.requiredPermission)).map((item) => {
          const Icon = item.icon;
          const sectionHeader = item.section && (
            <Typography
              key={`section-${item.section}`}
              variant="caption"
              sx={{
                px: 2,
                pt: 1.5,
                pb: 0.5,
                display: "block",
                color: "text.secondary",
                opacity: 0.55,
                fontWeight: 700,
                fontSize: 12,
              }}
            >
              {item.section}
            </Typography>
          );
          return (
            <Box key={item.label} sx={{ display: "contents" }}>
              {sectionHeader}
              <ListItemButton
                component={NavLink}
                to={item.path!}
                onClick={onNavigate}
                sx={{
                  borderRadius: 1,
                  border: "1px solid transparent",
                  "&:hover": {
                    bgcolor: surface.glassHover,
                  },
                  "&.active": {
                    bgcolor: brand.primary,
                    backgroundImage: "none",
                    color: "#fff",
                    border: `1px solid ${brand.primaryLight}`,
                    boxShadow: "0 8px 26px rgba(0,96,96,0.32)",
                    "& .MuiListItemIcon-root": { color: "#fff" },
                  },
                }}
              >
                <ListItemIcon sx={{ minWidth: 36, color: "inherit" }}>
                  <Icon size={20} />
                </ListItemIcon>
                <ListItemText primary={item.label} />
              </ListItemButton>
            </Box>
          );
        })}
      </List>
    </>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
}

// همیشه به‌صورت overlay روی محتوا باز می‌شود، حتی روی دسکتاپ — قبلاً روی دسکتاپ
// ۲۶۴px عرض ثابت اشغال می‌کرد؛ حالا با دکمه‌ی همبرگری در هدر باز/بسته می‌شود تا
// فضای بیشتری برای نمودارها بماند.
//
// عمداً از MUI Drawer استفاده نشده و کل Modal+Fade داخل یک CacheProvider جدا با
// کشِ emotion بدون stylis-plugin-rtl پیچیده شده: پلاگین RTL این پروژه، استایل
// inline‌ای که خودِ MUI برای ترنزیشن‌ها تزریق می‌کند (transform در Slide، opacity
// در Fade) را دوباره میرور می‌کند و رویش overwrite می‌شود — نتیجه، بسته به
// ترنزیشن، یا پنل کاملاً بیرون از صفحه می‌ماند یا opacity:0 می‌ماند حتی وقتی باز
// است (هر دو را مستقیم دیدیم: inline style درست بود، ولی computed style غلط).
// چون این زیردرخت دیگر RTL-mirror نمی‌شود، موقعیت با «right» فیزیکی نوشته
// می‌شود، نه inset-inline-*.
export default function Sidebar({ open, onClose }: Props) {
  return (
    <CacheProvider value={plainCache}>
      <Modal open={open} onClose={onClose} closeAfterTransition keepMounted slots={{ backdrop: Backdrop }}>
        <Fade in={open}>
          <Box
            sx={{
              position: "fixed",
              top: 0,
              right: 0,
              height: "100%",
              width: SIDEBAR_WIDTH,
              bgcolor: surface.glassStrong,
              backdropFilter: glassBlur,
              WebkitBackdropFilter: glassBlur,
              boxShadow: "-8px 0 32px rgba(0,0,0,0.35)",
              py: 3,
              display: "flex",
              flexDirection: "column",
              overflowY: "hidden",
              outline: "none",
            }}
          >
            <SidebarContent onNavigate={onClose} />
          </Box>
        </Fade>
      </Modal>
    </CacheProvider>
  );
}
