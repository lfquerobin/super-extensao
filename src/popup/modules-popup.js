(() => {
  let values = {}, failed = false, pending, saving = false;
  const controls = () => [...document.querySelectorAll('[data-module]')];
  const status = document.getElementById('modulesStatus');
  const isEnabled = id => values[id] === true;
  function render() {
    for (const control of controls()) control.checked = isEnabled(control.dataset.module);
    for (const id of ['autoplay','tabs','sync','vpn']) document.getElementById('tab-'+id).hidden = !isEnabled(id);
    document.getElementById('section-cleanup').hidden = !isEnabled('cleanup');
  }
  let currentNotice;
  function notice(key, kind) {
    currentNotice = [key, kind];
    status.textContent = SuperI18n.t(key);
    document.getElementById('modulesRetry').hidden = !failed && (!pending || saving);
    status.dataset.kind = kind;
    SuperAsyncState.applyStatePresentation(status, kind);
  }
  async function load() {
    controls().forEach(input => {input.disabled = true;});
    try {values = await SuperModules.read();failed = false;render();}
    catch {failed = true;render();notice('uiModulesReadFailed','error');}
    finally {controls().forEach(input => {input.disabled = failed;});}
  }
  globalThis.SuperModulesUI = {isEnabled, ready:load()};
  async function save(id, value) {
    if (saving) return;
    pending = {id, value};
    saving = true;
    controls().forEach(item => {item.disabled = true;});
    currentNotice = undefined;
    status.textContent = "";
    status.dataset.kind = "pending";
    SuperAsyncState.applyStatePresentation(status);
    document.getElementById("modulesRetry").hidden = true;
    try {
      const response = await chrome.runtime.sendMessage({action:'modules:set', id, value});
      if (!response?.ok) throw Error(response?.error);
      pending = undefined;
      values = response.modules;
      render();
      status.dataset.kind = "idle";
      if (response.reloading === false) location.reload();
    } catch (error) {
      saving = false;
      const vpnUncertain = ['ModuleVpnReleaseFailed','ModuleVpnStateUncertain'].includes(error?.message);
      notice(vpnUncertain ? 'uiModulesVpnStateUncertain' :
        error?.message === 'ModuleSyncBusy' ? 'uiModulesSyncBusy' : 'uiModulesWriteFailed','error');
      render();controls().forEach(item => {item.disabled = false;});
    }
  }
  for (const input of controls()) input.addEventListener('change', () => save(input.dataset.module, input.checked));
  document.getElementById('modulesRetry').addEventListener('click', () => {
    if (pending) void save(pending.id, pending.value);
    else location.reload();
  });
  SuperI18n.watch(() => {if (currentNotice) notice(...currentNotice);});
})();
