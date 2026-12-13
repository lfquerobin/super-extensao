/* SPDX-License-Identifier: MPL-2.0 */
import { createRouter, createWebHashHistory } from "vue-router";
import Overview from "./views/Overview";
import NewAccount from "./views/NewAccount";
import ImportExport from "./views/ImportExport";
import Connections from "./views/Connections";


export const routes = {
  OVERVIEW: "OVERVIEW",
  ACCOUNT_OPTIONS: "ACCOUNT_OPTIONS",
  NEW_ACCOUNT: "NEW_ACCOUNT",
  SET_KEY: "SET_KEY",
  FUNDING: "FUNDING",
  UPDATE: "UPDATE",
  IMPORTEXPORT: "IMPORTEXPORT",
  CONNECTIONS: "CONNECTIONS",
  DONATE: "DONATE",
};

export const router = createRouter({
  history: createWebHashHistory(),
  linkActiveClass: "active",
  routes: [
    { path: "/connections", name: routes.CONNECTIONS, component: Connections },
    { name: routes.OVERVIEW, component: Overview, path: "/" },
    { name: routes.NEW_ACCOUNT, component: NewAccount, path: "/new" },
    { name: routes.IMPORTEXPORT, component: ImportExport, path: "/importexport" },
    {
      name: routes.ACCOUNT_OPTIONS,
      component: () => import(/* webpackPrefetch: true */ "./views/AccountOptions"),
      path: "/options/:accountId",
    },
  ],
});
