const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Application root element was not found");
}

const root: HTMLElement = rootElement;

function renderStartupState(message: string, isError = false) {
  const shell = document.createElement("main");
  shell.setAttribute("role", isError ? "alert" : "status");
  shell.setAttribute("aria-live", "polite");
  shell.style.cssText = [
    "min-height:100vh",
    "display:grid",
    "place-items:center",
    "padding:24px",
    "direction:rtl",
    'font-family:"Yekan Bakh FaNum",Tahoma,sans-serif',
    "background:radial-gradient(circle at 50% 16%,rgba(75,201,192,.18),transparent 34%),#080d0d",
    "color:#f4fbfa",
    "text-align:center",
  ].join(";");

  const panel = document.createElement("section");
  panel.style.cssText = [
    "width:min(460px,100%)",
    "padding:28px",
    "border:1px solid rgba(75,201,192,.24)",
    "border-radius:18px",
    "background:rgba(12,24,24,.90)",
    "box-shadow:0 18px 55px rgba(0,96,96,.18)",
  ].join(";");

  const title = document.createElement("h1");
  title.textContent = isError ? "بارگذاری سامانه با خطا روبه‌رو شد" : "در حال بارگذاری سامانه";
  title.style.cssText = "margin:0 0 10px;font-size:20px;font-weight:800";

  const description = document.createElement("p");
  description.textContent = message;
  description.style.cssText = "margin:0;color:#a8c7c4;font-size:14px;line-height:1.9";

  panel.append(title, description);

  if (isError) {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "تلاش دوباره";
    retry.style.cssText = [
      "margin-top:18px",
      "border:0",
      "border-radius:10px",
      "padding:10px 18px",
      "background:#006060",
      "color:#fff",
      "font:inherit",
      "font-weight:700",
      "cursor:pointer",
    ].join(";");
    retry.addEventListener("click", () => window.location.reload());
    panel.append(retry);
  }

  shell.append(panel);
  root.replaceChildren(shell);
}

renderStartupState("لطفاً چند لحظه منتظر بمانید…");

void import("./bootstrap")
  .then(({ mountApplication }) => mountApplication(root))
  .catch((error: unknown) => {
    console.error("[startup] Application bootstrap failed", error);
    renderStartupState("اتصال برقرار است، اما رابط کاربری اجرا نشد. صفحه را دوباره بارگذاری کنید.", true);
  });
