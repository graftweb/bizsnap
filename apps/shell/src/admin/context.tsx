import { createContext, useContext } from "react";
import { adminApi, type AdminApi } from "./api";

const AdminApiContext = createContext<AdminApi | null>(null);

let shared: AdminApi | undefined;

/** The admin API: from the nearest provider (tests), else one shared client of /api. */
export function useAdminApi(): AdminApi {
  return useContext(AdminApiContext) ?? (shared ??= adminApi());
}

export const AdminApiProvider = AdminApiContext.Provider;
