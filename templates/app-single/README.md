# Pending overview (template: app without a router)

A BizSnap Mini App without a router, here a dashboard widget (`bizsnap.json` `widgets`): the count of documents waiting for approval and the first ones, which open in their app.

- The Shell draws the widget's card (title, menu, drag and resize handles) and mounts the app in it with `history: "isolated"`, which needs `routing.bindable` in `graft.json`. The app draws only the card's body, on a transparent background.
- The Shell passes the widget's placement as `app.context.params` (`WidgetParams` of `@bizsnap/sdk`: its id, settings and size in grid cells). The body adapts to its size with container queries (`@container`, `@[16rem]:flex`).
- `bizsnap.widget.setBadge` puts a count on the card's frame; `bizsnap.nav.open` opens a document in its app.
- Declare the sizes the widget supports (`size.default`, `min`, `max`, in columns of 12 and rows of 80px): the Shell gives it no other.

The same template fits a side panel or a one-screen tool: drop `widgets` from `bizsnap.json` and bind it to a path or a Shell query parameter instead.
