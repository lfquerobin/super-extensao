export class InitUserError extends Error {
  readonly Code = 86300;
  readonly Details = {Type:"DeviceLimit", Body:this.message};
}
