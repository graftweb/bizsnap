/** The administration pages' strings, apart from the Shell's own. */
import { useShell } from "../shell/context";

const zh = {
  title: "管理",
  "section.users": "用户",
  "section.roles": "角色",
  "section.org": "组织",
  "section.packages": "应用管理",
  "section.audit": "审计",
  "section.defaults": "默认布局",
  "section.tenant": "租户设置",
  "section.diagnostics": "应用诊断",
  soon: "这一页正在建设中。",
  loadFailed: "加载失败",
  notAvailable: "需要连接 Host 后端：开发时请用 VITE_BIZSNAP_API=http 运行 Shell。",
  retry: "重试",
  more: "加载更多",
  search: "搜索",
  "users.search": "搜索用户名、姓名或邮箱",
  "users.login": "用户名",
  "users.name": "姓名",
  "users.email": "邮箱",
  "users.roles": "角色",
  "users.status": "状态",
  "users.lastLogin": "最近登录",
  "users.active": "正常",
  "users.disabled": "已停用",
  "users.mustChange": "待改密码",
  "users.empty": "没有找到用户",
  never: "从未",
};

const en: Record<keyof typeof zh, string> = {
  title: "Administration",
  "section.users": "Users",
  "section.roles": "Roles",
  "section.org": "Organization",
  "section.packages": "Apps",
  "section.audit": "Audit",
  "section.defaults": "Default layouts",
  "section.tenant": "Tenant",
  "section.diagnostics": "App diagnostics",
  soon: "This page is being built.",
  loadFailed: "Could not load",
  notAvailable: "This needs the host backend: in development, run the Shell with VITE_BIZSNAP_API=http.",
  retry: "Retry",
  more: "Load more",
  search: "Search",
  "users.search": "Search by login, name or email",
  "users.login": "Login",
  "users.name": "Name",
  "users.email": "Email",
  "users.roles": "Roles",
  "users.status": "Status",
  "users.lastLogin": "Last sign-in",
  "users.active": "Active",
  "users.disabled": "Disabled",
  "users.mustChange": "Must change password",
  "users.empty": "No users found",
  never: "Never",
};

export type AdminKey = keyof typeof zh;
export type AdminTranslate = (key: AdminKey, vars?: Record<string, string>) => string;

export function adminTranslator(locale: string): AdminTranslate {
  const table = locale === "en" ? en : zh;
  return (key, vars) => {
    let s = table[key];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll("{" + k + "}", v);
    return s;
  };
}

export function useAdminT(): AdminTranslate {
  return adminTranslator(useShell().locale);
}
