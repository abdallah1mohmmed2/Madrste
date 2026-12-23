import { auth } from "../core/firebase";
import { cloudSync } from "../core/cloudSync";

type HistoryMessage = { role: "user" | "assistant"; content: string };
type ChatResponse = {
  reply?: string;
  agent?: string;
  provider?: string;
  model?: string;
  error?: string;
};

declare global {
  interface ImportMetaEnv {
    readonly VITE_AI_API_URL?: string;
  }
}

let launcher: HTMLButtonElement | null = null;
let panel: HTMLElement | null = null;
let messagesElement: HTMLElement | null = null;
let statusElement: HTMLElement | null = null;
let inputElement: HTMLTextAreaElement | null = null;
let sendButton: HTMLButtonElement | null = null;
let conversation: HistoryMessage[] = [];
let activeWorkspaceId: string | null = null;
let isSending = false;

function appendMessage(role: "user" | "assistant", content: string, meta?: string): HTMLElement {
  const row = document.createElement("div");
  row.className = `ai-chat-message ai-chat-message--${role}`;
  const bubble = document.createElement("div");
  bubble.className = "ai-chat-bubble";
  const body = document.createElement("p");
  body.className = "ai-chat-message-body";
  body.textContent = content;
  bubble.append(body);
  if (meta) {
    const details = document.createElement("span");
    details.className = "ai-chat-message-meta";
    details.textContent = meta;
    bubble.append(details);
  }
  row.append(bubble);
  messagesElement?.append(row);
  if (messagesElement) messagesElement.scrollTop = messagesElement.scrollHeight;
  return row;
}

function resetConversation(): void {
  conversation = [];
  if (!messagesElement) return;
  messagesElement.replaceChildren();
  appendMessage(
    "assistant",
    "مرحباً بك. أنا المساعد المركزي لمدرستي. أستطيع مساعدتك في الفهم والتحليل وصياغة الأعمال، وستظهر البيانات المدرسية فقط عندما تكون أداة القراءة المعتمدة متاحة.",
    "المساعد المركزي",
  );
}

function createPanel(): void {
  if (panel) return;
  panel = document.createElement("section");
  panel.className = "ai-assistant-panel";
  panel.setAttribute("aria-label", "مساعد مدرستي الذكي");
  panel.innerHTML = `
    <header class="ai-assistant-header">
      <div class="ai-assistant-heading">
        <span class="ai-assistant-mark" aria-hidden="true">✦</span>
        <div>
          <strong>مساعد مدرستي</strong>
          <span>المساعد المركزي والوكلاء المتخصصون</span>
        </div>
      </div>
      <button type="button" class="ai-assistant-close" aria-label="إغلاق المساعد">×</button>
    </header>
    <div class="ai-assistant-privacy">لا تكتب كلمات مرور أو بيانات شخصية حساسة. قد تُرسل رسالتك إلى مزود ذكاء اصطناعي خارجي.</div>
    <div class="ai-assistant-messages" role="log" aria-live="polite"></div>
    <form class="ai-assistant-form">
      <textarea rows="2" maxlength="6000" placeholder="اكتب سؤالك أو المهمة التي تريد المساعدة فيها..." aria-label="رسالتك"></textarea>
      <button type="submit">إرسال</button>
    </form>
    <div class="ai-assistant-status" aria-live="polite"></div>
  `;
  document.body.append(panel);
  messagesElement = panel.querySelector(".ai-assistant-messages");
  statusElement = panel.querySelector(".ai-assistant-status");
  inputElement = panel.querySelector("textarea");
  sendButton = panel.querySelector('button[type="submit"]');

  panel.querySelector(".ai-assistant-close")?.addEventListener("click", closePanel);
  panel.querySelector("form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void sendMessage();
  });
  inputElement?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      panel?.querySelector("form")?.requestSubmit();
    }
  });
  resetConversation();
}

function openPanel(): void {
  createPanel();
  panel?.classList.add("is-open");
  inputElement?.focus();
}

function closePanel(): void {
  panel?.classList.remove("is-open");
}

function setSending(value: boolean): void {
  isSending = value;
  if (sendButton) sendButton.disabled = value;
  if (inputElement) inputElement.disabled = value;
  if (statusElement) statusElement.textContent = value ? "جارٍ التواصل مع المساعد..." : "";
}

async function sendMessage(): Promise<void> {
  if (isSending || !inputElement) return;
  const message = inputElement.value.trim();
  if (!message) return;

  const apiBaseUrl = import.meta.env.VITE_AI_API_URL?.trim().replace(/\/+$/, "") || "";
  if (!apiBaseUrl) {
    appendMessage("assistant", "لم يتم إعداد عنوان خدمة الذكاء الاصطناعي بعد. يلزم نشر محرك madrstiAI ثم ضبط VITE_AI_API_URL في إعدادات بناء Madrste.");
    return;
  }

  const workspaceId = cloudSync.snapshot.workspaceId;
  const currentUser = auth.currentUser;
  if (!workspaceId || !currentUser) {
    appendMessage("assistant", "تعذر تحديد حسابك أو المدرسة الحالية. أعد تسجيل الدخول واختر المدرسة.");
    return;
  }

  if (activeWorkspaceId !== workspaceId) {
    activeWorkspaceId = workspaceId;
    resetConversation();
  }

  inputElement.value = "";
  appendMessage("user", message);
  const loadingRow = appendMessage("assistant", "جارٍ التفكير...");
  setSending(true);

  try {
    const idToken = await currentUser.getIdToken();
    const response = await fetch(`${apiBaseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
        "X-School-Workspace-Id": workspaceId,
      },
      body: JSON.stringify({
        message,
        history: conversation.slice(-10),
      }),
    });
    const result = await response.json() as ChatResponse;
    loadingRow.remove();

    if (cloudSync.snapshot.workspaceId !== workspaceId) {
      activeWorkspaceId = cloudSync.snapshot.workspaceId;
      resetConversation();
      return;
    }
    if (!response.ok) throw new Error(result.error || "تعذر تنفيذ الطلب.");

    const reply = result.reply || "لم يصل رد من المساعد.";
    const meta = [result.agent, result.provider, result.model].filter(Boolean).join(" · ");
    appendMessage("assistant", reply, meta || undefined);
    conversation.push(
      { role: "user", content: message },
      { role: "assistant", content: reply },
    );
    conversation = conversation.slice(-12);
  } catch (error) {
    loadingRow.remove();
    const messageText = error instanceof Error ? error.message : "حدث خطأ غير متوقع.";
    appendMessage("assistant", messageText);
  } finally {
    setSending(false);
    inputElement?.focus();
  }
}

export function mountAiAssistant(): void {
  const workspaceId = cloudSync.snapshot.workspaceId;
  if (activeWorkspaceId !== workspaceId) {
    activeWorkspaceId = workspaceId;
    resetConversation();
  }
  if (launcher?.isConnected) return;

  launcher = document.createElement("button");
  launcher.type = "button";
  launcher.className = "ai-assistant-launcher";
  launcher.id = "ai-assistant-launcher";
  launcher.innerHTML = '<span aria-hidden="true">✦</span><span>المساعد الذكي</span>';
  launcher.setAttribute("aria-label", "فتح المساعد الذكي");
  launcher.addEventListener("click", openPanel);
  document.body.append(launcher);
}

export function unmountAiAssistant(): void {
  launcher?.remove();
  panel?.remove();
  launcher = null;
  panel = null;
  messagesElement = null;
  statusElement = null;
  inputElement = null;
  sendButton = null;
  conversation = [];
  activeWorkspaceId = null;
  isSending = false;
}
