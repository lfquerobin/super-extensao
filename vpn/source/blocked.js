import { renderUi } from "../../ui/render.cjs";
import {confirmAction, cancelConfirmation} from "../../ui/confirmation.js";
import { messages } from "./messages";
const words = {
  brand: ["Super Extensão · VPN", "Super Extensão · VPN"],
  checking: ["Verificando a proteção…", "Checking protection…"],
  blocked: ["Navegação pausada pela VPN", "Browsing paused by VPN"],
  blockedHelp: [
    "A conexão protegida ainda não foi confirmada. Sites que usam VPN permanecem bloqueados. Em Recursos, você pode escolher se sites fora da VPN também ficam bloqueados durante falhas.",
    "The protected connection is not confirmed. VPN sites remain blocked. In Features, you can choose whether sites that bypass the VPN are also blocked during failures.",
  ],
  connected: ["Conexão VPN confirmada", "VPN connection confirmed"],
  connectedHelp: [
    "A conexão foi verificada e o bloqueio de emergência foi retirado. As regras de sites da VPN voltaram a valer. Você pode abrir o site novamente.",
    "The connection was verified and emergency blocking was lifted. VPN site rules apply again. You can open the site again.",
  ],
  released: ["Navegação liberada sem VPN", "Browsing released without VPN"],
  releasedHelp: [
    "O bloqueio de segurança não está ativo e a VPN está desconectada. Sua conexão normal será usada ao navegar.",
    "Safety blocking is inactive and the VPN is disconnected. Browsing will use your normal connection.",
  ],
  unconfirmed: ["Estado não confirmado", "State unconfirmed"],
  unconfirmedHelp: [
    "Não foi possível confirmar a proteção. Esta página não liberou a rede. Consulte novamente ou abra a extensão.",
    "Protection could not be confirmed. This page has not released networking. Check again or open the extension.",
  ],
  retry: ["Tentar reconectar", "Try reconnecting"],
  retrying: [
    "Tentando recuperar a conexão. O bloqueio permanece até a confirmação.",
    "Trying to recover the connection. Blocking remains until confirmation.",
  ],
  waiting: [
    "A conexão ainda não foi confirmada. O bloqueio permanece; o motor continuará as tentativas de recuperação.",
    "The connection is still unconfirmed. Blocking remains; the engine will continue recovery attempts.",
  ],
  unavailable: [
    "Abra a extensão para entrar na conta ou escolher um servidor. Nenhuma conexão antiga será restaurada por esta página.",
    "Open the extension to sign in or choose a server. This page will not restore an old connection.",
  ],
  refresh: ["Consultar estado", "Check state"],
  return: ["Voltar à página", "Return to page"],
  destination: ["Página de destino: ", "Destination: "],
  open: ["Abrir extensão", "Open extension"],
  release: ["Liberar navegação sem VPN", "Release browsing without VPN"],
  confirmTitle: [
    "Continuar sem a proteção da VPN?",
    "Continue without VPN protection?",
  ],
  confirmHelp: [
    "Isso desconecta a VPN e remove o bloqueio de segurança de todos os sites. O tráfego usará sua conexão normal e poderá expor seu IP.",
    "This disconnects the VPN and removes safety blocking for all sites. Traffic will use your normal connection and may expose your IP.",
  ],
  confirm: ["Confirmar liberação sem VPN", "Confirm release without VPN"],
  cancel: ["Manter bloqueio", "Keep blocking"],
  note: [
    "Nada é reaberto automaticamente. Após a VPN voltar, use Voltar à página quando disponível ou abra o endereço novamente. Formulários e pagamentos não são reenviados.",
    "Nothing reopens automatically. Once the VPN recovers, use Return to page when available or open the address again. Forms and payments are not resubmitted.",
  ],
  failed: [
    "A ação não foi confirmada. Consulte o estado antes de repetir.",
    "The action was not confirmed. Check state before repeating.",
  ],
};
export function returnTarget(hash) {
  if (!hash?.startsWith("#return=")) return undefined;
  const value = hash.slice("#return=".length);
  if (!/^https?:\/\//i.test(value) || /[\u0000-\u0020\u007f]/.test(value))
    return undefined;
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return undefined;
    return url;
  } catch {
    return undefined;
  }
}
export function mountProtection(
  root,
  request,
  preferences,
  timing = globalThis,
  navigate = (url) => root.ownerDocument.defaultView.location.replace(url),
) {
  const target = returnTarget(root.ownerDocument.defaultView.location.hash);
  let locale = "pt-BR",
    snapshot,
    busy = false,
    checking = false,
    polling = false,
    disposed = false,
    revision = 0,
    notice = "",
    error = "",
    confirm = false;
  const t = (key) => words[key]?.[locale === "en" ? 1 : 0] || messages[key]?.[locale] || key;
  const find = (id) => root.querySelector("#" + id);
  root.innerHTML = renderUi(`
    <img class="brand-mark" src="icons/super-icon.svg" width="32" height="40" alt="">
    <p class="brand" id="brand"></p><h1 id="title"></h1>
    <p id="help"></p><ui-notice id="reason" class="ui-notice-warning" hidden></ui-notice>
    <p id="notice" role="status"></p><ui-notice id="error" class="ui-notice-error" role="alert" hidden></ui-notice>
    <ui-note id="destination" class="muted" hidden></ui-note>
    <ui-actions>
      <ui-button class="ui-button-primary" id="return" hidden></ui-button>
      <ui-button class="ui-button-primary" id="connectFastest" hidden></ui-button>
      <ui-button id="retry" hidden></ui-button>
      <ui-button id="refresh"></ui-button>
      <ui-button as="a" id="open" target="_blank" rel="noopener"></ui-button>
    </ui-actions>
    <ui-actions id="releaseActions"><ui-button class="ui-button-danger" id="release"></ui-button></ui-actions>
    <p class="muted" id="note"></p>`);
  find("open").href = chrome.runtime.getURL("popup.html") + "#vpn";
  function setText(id, text) {
    const node = find(id);
    if (node.textContent !== text) node.textContent = text;
  }
  function render() {
    if (disposed) return;
    const focused = root.ownerDocument.activeElement;
    const status = snapshot?.status || "unconfirmed";
    if (root.dataset.status !== status) root.dataset.status = status;
    for (const id of [
      "brand",
      "retry",
      "connectFastest",
      "refresh",
      "return",
      "open",
      "release",
      "note",
    ])
      setText(id, t(id));
    setText("title", t(!snapshot && checking ? "checking" : status));
    setText("help", t(status + "Help"));
    const reason =
      snapshot?.status === "blocked" ? messages[snapshot.reason] : undefined;
    setText("reason", reason ? reason[locale] || reason.en : "");
    find("reason").hidden = !reason;
    find("error").hidden = !error;
    setText("notice", notice
      ? t(notice)
      : status === "blocked"
        ? t(snapshot.retryAvailable ? "waiting" : "unavailable")
        : "");
    setText("error", error
      ? messages[error]?.[locale] || messages[error]?.en || t("failed")
      : "");
    find("retry").hidden = status !== "blocked" || !snapshot.retryAvailable;
    find("retry").disabled = busy || checking;
    find("connectFastest").hidden = find("retry").hidden || !snapshot.signedIn;
    find("connectFastest").disabled = busy || checking;
    find("return").hidden = !target || status !== "connected";
    find("return").disabled = busy || checking;
    find("destination").hidden = !target;
    setText("destination", target
      ? t("destination") + target.host
      : "");
    find("refresh").disabled = busy || checking;
    find("release").hidden = status === "connected" || status === "released";
    find("releaseActions").hidden = find("release").hidden;
    find("release").disabled = busy || checking;

    root.setAttribute("aria-busy", String(busy || checking));
    root.ownerDocument.documentElement.lang = locale;
    const title = t("brand") + " — " + t(status);
    if (root.ownerDocument.title !== title) root.ownerDocument.title = title;
    if (root.contains(focused) && focused.hidden && !busy && !checking)
      find("refresh").focus({preventScroll: true});
  }
  function accept(value) {
    if (
      !value ||
      !["blocked", "connected", "released", "unconfirmed"].includes(
        value.status,
      ) ||
      typeof value.retryAvailable !== "boolean"
    )
      throw Error("VpnWorkerUnavailable");
    snapshot = value;
    if (value.status !== "blocked") notice = "";
    if (value.status === "connected" || value.status === "released") {
      confirm = false;
      cancelConfirmation(root.ownerDocument);
    }
  }
  function visibleStatus() {
    return [snapshot?.status, snapshot?.retryAvailable, snapshot?.signedIn, snapshot?.reason, notice, error];
  }
  async function refresh(background = false) {
    if (disposed || busy || checking || (background && polling)) return;
    const current = ++revision;
    const previous = visibleStatus();
    if (background) polling = true;
    else {
      checking = true;
      render();
    }
    try {
      const value = await request("protectionStatus");
      if (disposed || current !== revision) return;
      accept(value);
      error = "";
    } catch (failure) {
      if (!disposed && current === revision) {
        snapshot = undefined;
        error = failure?.message || "failed";
      }
    } finally {
      if (background) polling = false;
      if (!disposed && current === revision) {
        checking = false;
        if (!background || visibleStatus().some((value, index) => value !== previous[index]))
          render();
      }
    }
  }
  async function act(type, mode) {
    if (disposed || busy) return;
    // Invalidate any observer predating this explicit action.
    revision++;
    checking = false;
    busy = true;
    error = "";
    confirm = false;
    notice = type === "retryProtection" ? "retrying" : "";
    render();
    try {
      const result = await request(type, mode);
      if (disposed) return;
      if (type === "retryProtection") {
        accept(result);
        notice = result.status === "blocked" ? "waiting" : "";
      } else {
        snapshot = undefined;
      }
    } catch (failure) {
      if (!disposed) {
        snapshot = undefined;
        if (mode === "fastest") {
          notice = messages[failure?.message]?.[locale] ? failure.message : "failed";
        } else {
          error = failure?.message || "failed";
        }
      }
    } finally {
      if (!disposed) {
        busy = false;
        render();
      }
    }
    // Releasing is only reported after independent worker/DNR confirmation.
    if (!disposed) await refresh();
  }
  async function returnToPage() {
    if (
      disposed ||
      busy ||
      checking ||
      !target ||
      snapshot?.status !== "connected"
    )
      return;
    revision++;
    busy = true;
    error = "";
    render();
    try {
      const value = await request("protectionStatus");
      if (disposed) return;
      accept(value);
      if (snapshot.status === "connected") navigate(target.href);
    } catch (failure) {
      if (!disposed) {
        snapshot = undefined;
        error = failure?.message || "failed";
      }
    } finally {
      if (!disposed) {
        busy = false;
        render();
      }
    }
  }
  find("retry").addEventListener("click", () => void act("retryProtection"));
  find("connectFastest").addEventListener("click", () => {
    if (!find("connectFastest").hidden) void act("retryProtection", "fastest");
  });
  find("return").addEventListener("click", () => void returnToPage());
  find("refresh").addEventListener("click", () => void refresh());
  find("release").addEventListener("click", async () => {
    if (disposed || busy || checking || confirm) return;
    confirm = true;
    const status = snapshot?.status;
    const accepted = await confirmAction(root.ownerDocument, t("confirmHelp"), {
      locale, title: t("confirmTitle"), confirmLabel: t("confirm"), cancelLabel: t("cancel"),
    });
    const current = confirm && !disposed && !busy && snapshot?.status === status;
    confirm = false;
    if (accepted && current) void act("disconnect");
  });
  const untheme =
    preferences?.bindTheme(root.ownerDocument.documentElement) || (() => {});
  const unlocale =
    preferences?.locale.watch((value) => {
      locale = value === "en" ? "en" : "pt-BR";
      render();
    }) || (() => {});
  const interval = timing.setInterval(() => void refresh(true), 3000);
  render();
  void refresh();
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelConfirmation(root.ownerDocument);
    revision++;
    timing.clearInterval(interval);
    untheme();
    unlocale();
  };
  return { refresh, dispose };
}
