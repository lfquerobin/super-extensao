// Only these identifiers can cross the worker boundary. Never forward provider text.
const stages = {
  permissions: ["Permissões da extensão","Extension permissions"],
  config: ["Configuração OAuth","OAuth configuration"],
  consent: ["Janela de login do Google","Google sign-in window"],
  redirect: ["Retorno do Google","Google redirect"],
  exchange: ["Troca do código por token","Code exchange"],
  account: ["Consulta à conta do Drive","Drive account lookup"],
  file: ["Verificação do arquivo do perfil","Profile file check"],
};
const codes = {
  invalid_client: ["O Google rejeitou as credenciais do aplicativo. Confira o ID e o segredo em Conexões.","Google rejected the app credentials. Check the ID and secret in Connections."],
  unauthorized_client: ["O cliente OAuth não está autorizado para este fluxo.","The OAuth client is not authorized for this flow."],
  invalid_grant: ["A autorização é inválida, expirou ou foi revogada. Entre novamente.","The grant is invalid, expired or revoked. Sign in again."],
  access_denied: ["O acesso foi negado.","Access was denied."],
  redirect_uri_mismatch: ["O endereço de redirecionamento difere do registrado no Google. Confira Conexões.","The redirect URL differs from the one registered with Google. Check Connections."],
  invalid_scope: ["O Google rejeitou as permissões solicitadas.","Google rejected the requested permissions."],
  invalid_request: ["O Google rejeitou a solicitação OAuth.","Google rejected the OAuth request."],
  admin_policy_enforced: ["Uma política do administrador bloqueou o acesso.","An administrator policy blocked access."],
  deleted_client: ["O cliente OAuth foi excluído.","The OAuth client was deleted."],
  authError: ["O Drive rejeitou o token de acesso.","Drive rejected the access token."],
  UNAUTHENTICATED: ["O Drive não aceitou a autenticação.","Drive did not accept authentication."],
  insufficientPermissions: ["A autorização não inclui as permissões necessárias.","The grant lacks the required permissions."],
  accessNotConfigured: ["Confira se a API do Drive está ativada no projeto Google.","Check that the Drive API is enabled in the Google project."],
  notFound: ["O arquivo não foi encontrado ou está inacessível.","The file was not found or is inaccessible."],
};
const reasons = {
  ...codes,
  missingPermission: ["Falta permissão da extensão para acessar os serviços do Google.","The extension lacks permission to access Google services."],
  missingClient: ["Informe o ID do cliente Google em Conexões.","Enter the Google client ID in Connections."],
  closed: ["A janela foi fechada antes da conclusão do login.","The window was closed before sign-in finished."],
  browser: ["O navegador não concluiu o login.","The browser could not complete sign-in."],
  callback: ["O endereço de retorno ou o estado da sessão é inválido.","The callback address or session state is invalid."],
  missingCode: ["O Google não retornou um código de autorização válido.","Google did not return a valid authorization code."],
  missingRefresh: ["O Google não enviou o token de renovação. Autorize o acesso novamente.","Google did not return a refresh token. Grant access again."],
  missingAccess: ["O Google não enviou um token de acesso válido.","Google did not return a valid access token."],
  network: ["Falha de conexão com o Google.","Connection to Google failed."],
  timeout: ["A solicitação ao Google excedeu o tempo limite.","The Google request timed out."],
  malformed: ["Resposta inválida ou incompleta do Google.","Invalid or incomplete Google response."],
  trashed: ["O arquivo está na lixeira.","The file is in the trash."],
  mismatch: ["O arquivo retornado não corresponde ao perfil.","The returned file does not match this profile."],
  rejected: ["O Google recusou a solicitação sem um motivo reconhecido.","Google rejected the request without a recognized reason."],
  unknown: ["Não foi possível concluir esta etapa.","This step could not be completed."],
};
function providerCode(value) {
  return typeof value==="string" && Object.hasOwn(codes,value) ? value : undefined;
}
async function responseCode(response) {
  // Bound the error body as well as the successful Drive reads.
  const reader=response.body?.getReader?.();
  if (!reader) return;
  try {
    const decoder=new TextDecoder();
    let text="",size=0;
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>16384) {void reader.cancel().catch(()=>{});return;}
      text+=decoder.decode(value,{stream:true});
    }
    const error=JSON.parse(text+decoder.decode())?.error;
    return providerCode(error) || providerCode(error?.errors?.[0]?.reason) || providerCode(error?.status);
  } catch {return undefined;}
  finally {reader.releaseLock();}
}
function diagnostic(value) {
  if (typeof value?.stage!=="string" || !Object.hasOwn(stages,value.stage)) return;
  const {stage,reason,status}=value;
  return {stage,reason:typeof reason==="string" && Object.hasOwn(reasons,reason) ? reason : "unknown",
    ...(Number.isInteger(status) && status>=400 && status<=599 ? {status} : {})};
}
function reasonText(reason,locale) {
  if (typeof reason!=="string" || !Object.hasOwn(reasons,reason)) return "";
  return reasons[reason][locale==="pt-BR"?0:1]+(providerCode(reason)?" ("+reason+")":"");
}
function loginText(error,locale) {
  const info=diagnostic(error?.driveAuth);
  if (!info) return "";
  return stages[info.stage][locale==="pt-BR"?0:1]+" — "+reasonText(info.reason,locale)
    +(info.status?" (HTTP "+info.status+")":"");
}
module.exports={providerCode,responseCode,diagnostic,reasonText,loginText};
