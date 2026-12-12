import type { AppRole } from "../security/authorization";
import { agentOperationsRepository, type AgentOperationsRepository } from "./agentOperations";
import { activeAccount, withAiAgent } from "./tokenBudget";
import { mayUseAgent } from "./userChatScope";

export interface CommentAutomationInput {
  commentId: number;
  targetType: string;
  targetId: string;
  targetLabel?: string | null;
  text: string;
  actor: string;
  role: AppRole;
}

export interface CommentAutomationResult { agentId: string; reply: string; taskId: number }
type CommentResponder = (input: CommentAutomationInput & { agentId: string }) => Promise<string>;

function agentForTarget(targetType: string): string {
  if (/alert|هشدار/i.test(targetType)) return "alert-agent";
  if (/data|quality|سلامت/i.test(targetType)) return "quality-agent";
  if (/report|chart|kpi|گزارش/i.test(targetType)) return "reporting-agent";
  return "comment-agent";
}

function deterministicReply(input: CommentAutomationInput & { agentId: string }): string {
  const actionRequested = /(اصلاح|تغییر|حذف|مخفی|اقدام|پیگیری|فیلتر)/i.test(input.text);
  const label = input.targetLabel ? ` «${input.targetLabel}»` : "";
  return actionRequested
    ? `کامنت مربوط به${label} بررسی و برای پیگیری ثبت شد. اگر اقدام باعث تغییر داده یا نمایش گزارش شود، اجرای آن فقط پس از تأیید Owner در دستیار انجام می‌شود.`
    : `کامنت مربوط به${label} توسط ایجنت تخصصی بررسی شد و در زمینه تحلیل بعدی این هشدار لحاظ می‌شود.`;
}

export function createCommentAutomation(deps: { operations: AgentOperationsRepository; respond?: CommentResponder }) {
  return {
    async review(input: CommentAutomationInput): Promise<CommentAutomationResult | null> {
      const agentId = agentForTarget(input.targetType);
      const account = activeAccount();
      if (!deps.operations.isEnabled(agentId) || account && !mayUseAgent(account, agentId)) return null;
      const task = deps.operations.createCommentTask({ commentId: input.commentId, targetType: input.targetType, targetId: input.targetId, agentId });
      deps.operations.markRunning([agentId], `comment:${input.targetType}:${input.targetId}`);
      try {
        const reply = deps.respond
          ? await withAiAgent(agentId, () => deps.respond!({ ...input, agentId }))
          : deterministicReply({ ...input, agentId });
        deps.operations.completeCommentTask(task.id, reply);
        deps.operations.markCompleted([agentId], "کامنت بررسی شد");
        return { agentId, reply, taskId: task.id };
      } catch (error) {
        console.error("[comment-agent] review failed", error);
        deps.operations.failCommentTask(task.id, "بررسی خودکار کامنت کامل نشد.");
        deps.operations.markFailed([agentId], "بررسی خودکار کامنت کامل نشد");
        return null;
      }
    },
  };
}

let responder: CommentResponder | undefined;
export function configureCommentAutomation(value: CommentResponder): void { responder = value; }
export function reviewCommentWithAgents(input: CommentAutomationInput) {
  return createCommentAutomation({ operations: agentOperationsRepository(), respond: responder }).review(input);
}
