// Apply the theme before the first paint: the saved preference, else the system's.
(function () {
  try {
    var p = localStorage.getItem("bizsnap.theme");
    var dark = p === "dark" || (p !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  } catch (e) {}
})();
