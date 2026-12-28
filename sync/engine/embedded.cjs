"use strict";
const {fail} = require("./tree.cjs");
const {selectCategories, validPassphrase, settingsPassword} = require("../settings-profile.cjs");
const {portable} = require("./settings-credentials.cjs");
const {decode,encode} = require("./crypto.cjs");
const {equal} = require("./settings-merge.cjs");

// An encrypted JSON envelope uses only hex and standard base64. Its alphabet
// cannot end an XML comment. Remove it before parsing the bookmark-map trailer.
const marker = "<!-- SuperExtensao settings";
function split(text) {
  const index = text.lastIndexOf(marker);
  if (index < 0) return {text};
  const match = /^<!-- SuperExtensao settings v1 (\{"salt":"[a-f0-9]{128}","ciphertext":"[A-Za-z0-9+/]+=*"}) -->\s*$/.exec(text.slice(index));
  if (!match || text.indexOf(marker) !== index) fail("SyncSettingsInvalid");
  return {text:text.slice(0,index).trimEnd()+"\n",content:match[1]};
}
function append(text, content) {
  return content ? text.trimEnd()+"\n"+marker+" v1 "+content+" -->\n" : text;
}
async function plan(api,profile,state,content,dryRun) {
  if (!profile.includeSettings) return {content};
  const password = settingsPassword(profile);
  if (!api || !validPassphrase(password)) fail("SyncSettingsInvalid");
  if (!content && (state.embedded?.base || profile.strategy==="slave")) fail("SyncSettingsRecovery");
  const keys = selectCategories(profile.settingsCategories);
  const settings = require("./settings.cjs");
  const file = {exists:!!content,content};
  const result = await settings.prepare({api,keys,file,password,name:profile.bookmark_file,profile,
    state:state.embedded || {},dryRun});
  if (dryRun) return {stats:result.stats};
  const {before,target,payload,stats,upload} = result;
  state.embedded ||= {backups:[]};
  if (stats.local || upload) settings.backup(state.embedded,before);
  return {content:payload,upload,step:{keys,before,target}};
}
// Old interrupted writes and bookmark-only edits can bypass settings.prepare.
async function scrub(text,profile) {
  const document=split(text);
  if (!document.content) return text;
  const key=settingsPassword(profile);
  if (!validPassphrase(key)) fail("SyncEncryptionRequired");
  const data=require("./settings.cjs").parse(await decode(document.content,key,profile.bookmark_file));
  const clean=portable(data);
  if (clean===data) return text;
  return append(document.text,await encode(JSON.stringify({format:"super-settings",version:1,data:clean}),key));
}
async function verifyResume(journal,profile,text) {
  if (!journal.preferences) return;
  journal.preferences.before=portable(journal.preferences.before);
  journal.preferences.target=portable(journal.preferences.target);
  const key = settingsPassword(profile);
  if (!profile.includeSettings || !validPassphrase(key)) fail("SyncProfileChanged");
  const {content} = split(text);
  if (!content) fail("SyncSettingsRecovery");
  await decode(content,key,profile.bookmark_file);
}
async function verify(api,profile,step,accepted) {
  if (!step) return;
  const keys = selectCategories(profile.settingsCategories);
  if (!profile.includeSettings || !step.keys.every(key=>keys.includes(key))) fail("SyncProfileChanged");
  const settings = require("./settings.cjs");
  const current = await settings.read(api,step.keys);
  if (accepted && equal(current,step.target)) return;
  if (!equal(current,step.before)) fail("SyncSettingsChanged");
  settings.checkConsent(profile,current,step.target);
}
async function finish(api,profile,state,step,check,acceptSettingsChange) {
  if (!step) return false;
  await verify(api,profile,step,true);
  const settings = require("./settings.cjs");
  let reload = false;
  if (!equal(await settings.read(api,step.keys),step.target))
    reload = await settings.apply(api,step.before,step.target,check,acceptSettingsChange);
  state.embedded.base = {...state.embedded.base,...step.target};
  return reload;
}
module.exports = {split,append,plan,verify,verifyResume,finish,scrub};
