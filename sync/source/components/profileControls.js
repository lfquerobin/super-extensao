import {h,resolveComponent} from "vue";
function control(name,suffix,render) {
  return {
    name,props:["value"],emits:["input"],
    render() {
      const label=this.t("Label"+suffix),description=this.t("Description"+suffix);
      const input=value=>this.$emit("input",value);
      return h("section",{class:"mb-4"},[
        h(resolveComponent("UiTitle"),{as:"h3"},{default:()=>label}),
        h(resolveComponent("UiNote"),null,{default:()=>description}),
        render.call(this,label,input),
      ]);
    },
  };
}
function toggle(name,key) {
  return {name,props:["value"],emits:["input"],render(){
    return h(resolveComponent("SyncSwitch"),{
      label:this.t("Label"+key),hint:this.t("Description"+key),
      inputValue:this.value,onChange:value=>this.$emit("input",value),
    });
  }};
}
function choice(name,key,options) {
  return control(name,key,function(label,input) {
    return h(resolveComponent("SyncRadioGroup"),{value:this.value,onChange:input,"aria-label":label},{
      default:()=>options.map(([value,title])=>h(resolveComponent("SyncRadio"),{key:String(value),value,label:this.t("Label"+title)})),
    });
  });
}
export const OptionAutoSync=toggle("OptionAutoSync","Autosync");
export const OptionSyncOnStartup=toggle("OptionSyncOnStartup","Synconstartup");
export const OptionSyncIntervalEnabled=toggle("OptionSyncIntervalEnabled","Syncintervalenabled");
export const OptionAllowRedirects=toggle("OptionAllowRedirects","Allowredirects");
export const OptionClientCert=toggle("OptionClientCert","Clientcert");
export const OptionSyncStrategy=choice("OptionSyncStrategy","Strategy",[
  ["default","Strategydefault"],["slave","Strategyslave"],["overwrite","Strategyoverwrite"],
]);
export const OptionNestedSync=choice("OptionNestedSync","NestedSync",[[false,"NestedSyncNo"],[true,"NestedSyncYes"]]);
export const OptionFailsafe=choice("OptionFailsafe","Failsafe",[[true,"Failsafeon"],[false,"Failsafeoff"]]);
export const OptionFileType=choice("OptionFileType","Filetype",[["xbel","Filetypexbel"],["html","Filetypehtml"]]);
const minutes=[5,10,15,20,25,30,45,60,120,180,240,360,480,720,960,1440];
export const OptionSyncInterval=control("OptionSyncInterval","Syncinterval",function(label,input){
  const distance=n=>Math.abs(n-this.value);
  const selected=minutes.reduce((best,m)=>distance(m)<distance(best)?m:best);
  return h(resolveComponent("SyncSlider"),{
    min:0,max:minutes.length-1,step:1,"aria-label":label,"aria-valuetext":selected+" min",value:minutes.indexOf(selected),onInput:index=>input(minutes[index]),
  },{"thumb-label":({value})=>minutes[value]%60?minutes[value]+" min":minutes[value]/60+" h"});
});
export function repositoryUrl(value) {
  try {
    const url=new URL(value);
    return ["https:","http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {return false;}
}
export const gitFile=value=>!!value && value.split("/").every(part=>!!part.trim() && !/^(?:\.{1,2}|\.git)$/i.test(part) && !part.includes("\\"));
export const driveFile=value=>!!value?.trim() && !value.includes("/");
