/* SPDX-License-Identifier: MPL-2.0 */
import { getCurrentInstance, h, mergeProps, vModelDynamic, withDirectives } from "vue";
import { asyncStateMarkup, savePresentation, statePresentation } from "./async-state.js";
import catalog from "./catalog.json";
import { installStructures } from "./vue-structures.js";

export function installUi(app) {
  installStructures(app);
  app.component("UiAsyncState", {
    inheritAttrs: false,
    props: { kind: String, text: String, detail: String, retry: String, disabled: Boolean, progress: { default: undefined } },
    emits: ["retry"],
    setup(props, { attrs, emit }) {
      return () => h("div", mergeProps(attrs, { innerHTML: asyncStateMarkup(props), onClick(event) {
        if (event.target.closest("button") && !props.disabled) emit("retry");
      } }));
    },
  });
  const AsyncState = app.component("UiAsyncState");
  app.component("UiSaveState", {
    props: { saving: Boolean, saved: Boolean, dirty: Boolean, error: String, invalid: String, labels: Object },
    emits: ["retry"],
    setup(props, { emit }) {
      return () => {
        const { text, role, retry } = savePresentation(props, props.labels);
        if (!text) return null;
        return h(AsyncState, {
          text, kind: role === "alert" ? "error" : props.saving ? "loading" : "success",
          retry: retry ? props.labels.retry : "", onRetry: () => emit("retry"),
        });
      };
    },
  });
  for (const [key, spec] of Object.entries(catalog)) {
    const name = "Ui" + key[0].toUpperCase() + key.slice(1);
    const control = spec.tag === "input";
    app.component(name, {
      inheritAttrs: false,
      props: control ? { modelValue: null, modelModifiers: Object } : {},
      emits: control ? ["update:modelValue"] : [],
      setup(props, { attrs, slots, emit, expose }) {
        const instance = getCurrentInstance();
        if (control) expose({ focus: options => instance.vnode.el?.focus(options) });
        return () => {
          const { as: variant, ...input } = attrs;
          const tag = variant || spec.tag;
          if (!(spec.tags || [spec.tag]).includes(tag)) throw Error(`Invalid tag for ${name}: ${tag}`);
          const data = mergeProps(spec.attrs || {}, input, { class: spec.class });
          if (tag !== "button" && tag !== "input") delete data.type;
          if (key === "notice") {
            const kind = data.kind;
            delete data.kind;
            if (kind) {
              const state = statePresentation(kind);
              data.class = [attrs.class, state.className];
              data.role = attrs.role || state.role;
              data["aria-busy"] = state.busy;
              data["data-state"] = kind;
            }
          }
          if (control && Object.hasOwn(instance.vnode.props || {}, "modelValue")) {
            data["onUpdate:modelValue"] = value => emit("update:modelValue", value);
            return withDirectives(h(tag, data, slots.default?.()), [
              [vModelDynamic, props.modelValue, undefined, props.modelModifiers || {}],
            ]);
          }
          return h(tag, data, slots.default?.());
        };
      },
    });
  }
}
