import { createCn } from "cn/config";

/** Joins class names and resolves Tailwind conflicts, knowing BizSnap's own utilities (text-dense). */
export const cn = createCn({ extend: { classGroups: { "font-size": [{ text: ["dense"] }] } } });
