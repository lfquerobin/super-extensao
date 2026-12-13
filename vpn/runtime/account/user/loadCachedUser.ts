import { storedUser } from "./storedUser";
import { isUserResult } from "./User";

export async function loadCachedUser() {
  const {user, ...cache} = await storedUser.load();
  return {...cache, user: isUserResult(user) ? user.User : user};
}
