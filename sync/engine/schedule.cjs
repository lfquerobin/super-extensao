function dueAction(profile, now, online=true, restored=false) {
  if (!online) return null;
  if (profile.scheduled) return "sync";
  const action = profile.notifyOnly ? "check" : "sync";
  const interval = (profile.syncInterval || 15) * 60000;
  if (profile.error) {
    if (!profile.isTransientError ||
        !(profile.enabled || profile.syncIntervalEnabled || profile.syncOnStartupEnabled)) return null;
    const delay = Math.min(3600000,profile.syncIntervalEnabled ? interval : Infinity,
      60000 * 2 ** Math.max(0,(profile.errorCount || 1)-1));
    return restored || now - (profile.lastAttempt || 0) > delay ? action : null;
  }
  if (profile.notifyOnly && profile.checkScheduled) return action;
  const previous = Math.max(profile.lastSync || 0, profile.notifyOnly && profile.lastCheck || 0);
  return profile.syncIntervalEnabled && now - previous > interval ? action : null;
}
module.exports = {dueAction};
