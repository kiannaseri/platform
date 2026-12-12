import { Router } from "express";
import { tshopBasketRouter } from "./basket";
import { tshopClubRouter } from "./club";
import { tshopEcommerceRouter } from "./ecommerce";
import { tshopHorecaRouter } from "./horeca";
import { tshopPnlRouter } from "./pnl";
import { tshopReceivablesRouter } from "./receivables";
import { tshopTargetsRouter } from "./targets";
import { requirePermission } from "../../middleware/requireAuth";

export const tshopInsightsRouter = Router();

tshopInsightsRouter.use("/horeca", tshopHorecaRouter);
tshopInsightsRouter.use("/basket", tshopBasketRouter);
tshopInsightsRouter.use("/receivables", tshopReceivablesRouter);
tshopInsightsRouter.use("/targets", tshopTargetsRouter);
tshopInsightsRouter.use("/club", tshopClubRouter);
tshopInsightsRouter.use("/pnl", requirePermission("pnl:read"), tshopPnlRouter);
tshopInsightsRouter.use("/ecommerce", tshopEcommerceRouter);
