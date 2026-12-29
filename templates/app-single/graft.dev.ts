// Stand-ins for the BizSnap Shell, with the params the Shell gives a widget on a dashboard.
import { devShell } from "@bizsnap/dev";
import type { WidgetParams } from "@bizsnap/sdk";

const params: WidgetParams = { widget: "pending", placement: "dev", config: {}, size: { columns: 4, rows: 3 } };

export default devShell({ params: { ...params } });
