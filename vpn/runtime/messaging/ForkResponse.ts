export type ForkResponse = {
  type:"success" | "error";
  token?:string;
  payload?: {message?:string; title?:string};
  partnerId?:string;
};
