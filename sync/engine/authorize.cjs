// Chromium OAuth for the single-file Drive permission. Do not expose the
// authorization code, access token or remote error bodies to the UI or logs.
const {diagnostic,providerCode,responseCode}=require("./drive-diagnostics.cjs");
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const nonce = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
async function authorizeDrive(api = chrome, request = globalThis.fetch.bind(globalThis), fileId) {
  let stage="permissions";
  const denied = (reason,status) => {
    const error=Error(stage==="file"?"SyncGoogleFileUnavailable":"LabelLoginFlowError");
    error.driveAuth=diagnostic({stage,reason,status});
    throw error;
  };
  try {
    return await login();
  } catch (error) {
    denied(error?.driveAuth?.reason,error?.driveAuth?.status);
  }
  async function login() {
    async function invoke(run) {
      const {value,message}=await new Promise(resolve=>run(value=>resolve({value,message:api.runtime?.lastError?.message})));
      if (message) denied(stage!=="consent"?"unknown":/user (closed|cancelled|canceled)/i.test(message)?"closed":"browser");
      return value;
    }
    const origins = ["https://oauth2.googleapis.com/", "https://www.googleapis.com/"];
    if (!await invoke(cb => api.permissions.contains({origins},cb))) denied("missingPermission");
    stage="config";
    const key = "superSync:oauthClients";
    const config = (await api.storage.local.get(key))[key];
    if (!config?.googleClientId) denied("missingClient");
    const verifier = nonce(), state = nonce();
    const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const redirect_uri = api.identity.getRedirectURL();
    const client_id = config.googleClientId;
    const query = new URLSearchParams({
      client_id, redirect_uri, state, scope:"https://www.googleapis.com/auth/drive.file",
      prompt:"consent", response_type:"code", access_type:"offline",
      code_challenge_method:"S256", code_challenge:b64url(new Uint8Array(challenge)),
    });
    const url = "https://accounts.google.com/o/oauth2/v2/auth?" + query;
    stage="consent";
    const result = await invoke(cb => api.identity.launchWebAuthFlow({url,interactive:true},cb));
    if (!result) denied("browser");
    stage="redirect";
    const redirect = new URL(result), params = redirect.searchParams;
    if (redirect.origin + redirect.pathname !== redirect_uri ||
        params.getAll("state").length !== 1 || params.get("state") !== state) denied("callback");
    if (params.has("error")) denied(providerCode(params.get("error")) || "rejected");
    if (params.getAll("code").length !== 1 || !params.get("code")) denied("missingCode");
    async function json(endpoint,init) {
      const signal=AbortSignal.timeout(30000);
      let response;
      try {
        response=await request(endpoint,{...init,redirect:"error",credentials:"omit",cache:"no-store",signal});
      } catch (error) {denied(signal.aborted || error?.name==="TimeoutError"?"timeout":"network");}
      if (!response.ok) denied(await responseCode(response) || "rejected",response.status);
      try {return await response.json();}
      catch {denied(signal.aborted?"timeout":"malformed");}
    }
    stage="exchange";
    const tokens = await json("https://oauth2.googleapis.com/token",{
      method:"POST",
      body:new URLSearchParams({client_id,client_secret:config.googleClientSecret || "",redirect_uri,
        grant_type:"authorization_code",code_verifier:verifier,code:params.get("code")}),
    });
    if (typeof tokens?.access_token!=="string" || !tokens.access_token) denied("missingAccess");
    if (typeof tokens.refresh_token!=="string" || !tokens.refresh_token) denied("missingRefresh");
    stage="account";
    const info = await json("https://www.googleapis.com/drive/v3/about?fields=user/displayName",{
      headers:{Authorization:"Bearer "+tokens.access_token},
    });
    const username = info?.user?.displayName;
    if (typeof username !== "string") denied("malformed");
    if (fileId) {
      const path = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId);
      stage="file";
      const file = await json(path+"?fields=id,trashed",{headers:{Authorization:"Bearer "+tokens.access_token}});
      if (file?.id!==fileId) denied("mismatch");
      if (file.trashed) denied("trashed");
    }
    return {username,refresh_token:tokens.refresh_token};
  }
}
// Older records only contain the translated text, stage and HTTP status.
function isDriveAuthError({error,errorCode},messages) {
  if (!error) return false;
  if (errorCode) return errorCode==="SyncGoogleAuthorizationRequired";
  return Object.values(messages.SyncGoogleAuthorizationRequired).some(text=>String(error).startsWith(text));
}
module.exports = {authorizeDrive,isDriveAuthError};
