const key="superSync:logs";
const truncateLogLine=text=>text.length>10000?text.slice(0,9989)+"[truncated]":text;
let writing=Promise.resolve();
const logger={
  log(text) {
    const message=truncateLogLine(new Date().toISOString()+" "+text);
    writing=writing.then(async()=>{
      const lines=await logger.getLogs();
      await chrome.storage.local.set({[key]:[...lines.slice(-999),message]});
    }).catch(()=>{});
    return writing;
  },
  async getLogs() {
    const lines=(await chrome.storage.local.get(key))[key];
    return Array.isArray(lines)?lines.filter(line=>typeof line==="string").map(truncateLogLine):[];
  },
  anonymizeLogs(lines) {
    // Only release known diagnostic fields, including when the old log contains raw URLs.
    return lines.map(line=>{
      const code=line.match(/Super Sync [^:]+: (completed|Sync[A-Za-z]+)( HTTP \d{3})?/);
      return code?code[1]+(code[2]||""):"[redacted]";
    });
  },
  download(name,blob) {
    const anchor=document.createElement("a");
    anchor.href=URL.createObjectURL(blob);
    anchor.download=name;
    anchor.click();
    setTimeout(()=>URL.revokeObjectURL(anchor.href),1000);
  },
};
module.exports={logger,truncateLogLine};
