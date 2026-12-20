/* Tema se postavlja prije iscrtavanja da ne bi bljesnula pogrešna boja */
(function () {
  var dark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
})();
