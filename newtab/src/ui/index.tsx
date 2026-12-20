import React from "react";
import catalog from "../../../ui/catalog.json";
import {statePresentation, progressValue, AsyncState} from "../../../ui/async-state";
import {openModal} from "../../../ui/modal";

// React adapter for the same catalog used by the popup, Vue and native VPN.
type Kind = keyof typeof catalog;
type Spec = { tag: string; class: string; attrs?: Record<string, string>; tags?: string[] };
function component<P extends React.HTMLAttributes<HTMLElement>, Element extends HTMLElement = HTMLElement>(kind: Kind, defaultTag?: string, variant?: string) {
  const spec: Spec = catalog[kind];
  const Component = React.forwardRef<Element, P & { as?: string }>((attributes, ref) => {
    const { as, className, children, ...props } = attributes;
    const tag = as || defaultTag || spec.tag;
    if (!(spec.tags || [spec.tag]).includes(tag)) throw new Error(`Invalid tag for ${kind}: ${tag}`);
    const defaults = { ...spec.attrs };
    if (tag === "a") delete defaults.type;
    const inputType = (props as React.InputHTMLAttributes<HTMLInputElement>).type;
    const controlClass = kind === "control" && tag === "input" && ["checkbox", "radio", "range", "color", "file"].includes(inputType || "")
      ? "ui-" + inputType : spec.class;
    return React.createElement(tag, { ...defaults, ...props, ref, className: [variant || controlClass, className].filter(Boolean).join(" ") }, children);
  });
  Component.displayName = "Ui" + kind[0].toUpperCase() + kind.slice(1);
  return Component;
}

export const UiButton = component<React.ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>("button");
// Interactive surfaces (map nodes, artwork, editable task text) need native
// semantics and forwarded refs without the fixed dimensions of form controls.
export const UiSurfaceButton = component<React.ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>("button", "button", "ui-surface-button");
export const UiInlineInput = component<React.InputHTMLAttributes<HTMLInputElement>, HTMLInputElement>("control", "input", "ui-inline-input");
export const UiCard = component<React.FieldsetHTMLAttributes<HTMLFieldSetElement>>("card");
export const UiField = component<React.LabelHTMLAttributes<HTMLLabelElement>>("field");
export const UiCheck = component<React.LabelHTMLAttributes<HTMLLabelElement>>("check");
export const UiInput = component<React.InputHTMLAttributes<HTMLInputElement>, HTMLInputElement>("control");
export const UiSelect = component<React.SelectHTMLAttributes<HTMLSelectElement>, HTMLSelectElement>("control", "select");
export const UiTextarea = component<React.TextareaHTMLAttributes<HTMLTextAreaElement>, HTMLTextAreaElement>("control", "textarea");
export const UiSwitch = component<Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">, HTMLInputElement>("switch");
export const UiToggle = component<React.LabelHTMLAttributes<HTMLLabelElement>, HTMLLabelElement>("toggle");
export const UiHeading = component<React.HTMLAttributes<HTMLDivElement>, HTMLDivElement>("heading");
export const UiEmpty = component<React.HTMLAttributes<HTMLElement>>("empty");
export const UiNav = component<React.HTMLAttributes<HTMLElement>>("nav");
export const UiTab = component<React.ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>("tab");
export const UiForm = component<React.FormHTMLAttributes<HTMLFormElement>, HTMLFormElement>("form");
export const UiFieldset = component<React.FieldsetHTMLAttributes<HTMLFieldSetElement>, HTMLFieldSetElement>("fieldset");
export const UiSr = component<React.HTMLAttributes<HTMLSpanElement>, HTMLSpanElement>("sr");
export const UiActions = component<React.HTMLAttributes<HTMLDivElement>>("actions");
export const UiStack = component<React.HTMLAttributes<HTMLDivElement>>("stack");
export const UiNote = component<React.HTMLAttributes<HTMLParagraphElement>>("note");
export const UiNotice = component<React.HTMLAttributes<HTMLParagraphElement>>("notice");
export const UiTitle = component<React.HTMLAttributes<HTMLHeadingElement>>("title");

export const UiAsyncState: React.FC<AsyncState & {className?: string; onRetry?: () => void}> = ({kind = "", text, detail, retry, disabled, progress, className, onRetry}) => {
  if (!kind) return null;
  const state = statePresentation(kind);
  return <div className={[state.className, className].filter(Boolean).join(" ")} role={state.role} aria-atomic="true" aria-busy={state.busy} data-state={kind}>
    <p>{text}</p>{detail && <p>{detail}</p>}
    {progress !== undefined && <progress className="ui-progress" max={100} value={progressValue(progress)} aria-label={text} />}
    {retry && <UiButton className="ui-button-secondary" disabled={disabled} onClick={onRetry}>{retry}</UiButton>}
  </div>;
};

export const UiDisclosure: React.FC<{title: string; children: React.ReactNode}> = ({title, children}) => {
  const [expanded, setExpanded] = React.useState(false);
  return <details className="ui-disclosure" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{title}</summary>
    {expanded && <UiStack className="ui-disclosure-body">{children}</UiStack>}
  </details>;
};

export const UiEditorCard: React.FC<{as?: "div" | "fieldset"; title: string; description?: string; actions?: React.ReactNode; children?: React.ReactNode}> = ({as = "fieldset", title, description, actions, children}) => (
  <UiCard as={as} className="Widget ui-editor" aria-label={title} role={as === "div" ? "group" : undefined}>
    <div className="ui-editor-heading"><h4>{title}</h4>{actions && <UiActions>{actions}</UiActions>}</div>
    {description && <UiNote>{description}</UiNote>}
    {children && <UiStack className="ui-editor-body">{children}</UiStack>}
  </UiCard>
);

type DialogProps = React.DialogHTMLAttributes<HTMLDialogElement> & {
  onDismiss: () => void;
  initialFocus?: (dialog: HTMLDialogElement) => HTMLElement | null;
  active?: boolean;
  onExited?: () => void;
};
export function UiDialog({onDismiss, initialFocus, active = true, onExited, ...props}: DialogProps) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const handlers = React.useRef({onDismiss, onExited});
  handlers.current = {onDismiss, onExited};
  const release = React.useRef<() => void>();
  React.useLayoutEffect(() => () => release.current?.(), []);
  React.useLayoutEffect(() => {
    const element = dialog.current!;
    if (active) {
      release.current = openModal(element, () => handlers.current.onDismiss(), initialFocus?.(element));
      return;
    }
    // Release after React restores selection so focus stays on the opener.
    release.current?.();
    release.current = undefined;
    // Wait only for this surface, never a descendant's loading animation.
    let cancelled = false;
    const exit = element.getAnimations?.().find((animation: Animation & { transitionProperty?: string }) =>
      animation.transitionProperty === "opacity");
    const finish = () => { if (!cancelled) handlers.current.onExited?.(); };
    if (exit) void exit.finished.then(finish, finish);
    else finish();
    return () => { cancelled = true; };
  }, [active]);
  return <dialog ref={dialog} {...props} />;
}

export const UiModal: React.FC<{title: string; closeLabel: string; onClose: () => void; children: React.ReactNode}> = ({title, closeLabel, onClose, children}) => {
  return <UiDialog onDismiss={onClose} className="ui-modal" aria-label={title}>
    <UiActions className="ui-actions-end"><UiButton onClick={onClose}>{closeLabel}</UiButton></UiActions>
    {children}
  </UiDialog>;
};
