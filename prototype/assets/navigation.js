/* Routes shared by the launcher and the two prototype entry documents. */
window.FDNavigation = (() => {
  const root=new URL('../',document.currentScript.src);
  const entryFor=route=>route==='screen'?'screen':route.startsWith('admin')?'admin':'student';
  const defaultRoute=entry=>entry==='admin'?'admin/dashboard':entry==='screen'?'screen':'explore';
  function entryAt(pathname) {
    if(pathname===new URL('display.html',root).pathname)return 'screen';
    if(['admin/index.html','admin/'].some(path=>pathname===new URL(path,root).pathname))return 'admin';
    return 'student';
  }
  function urlFor(route,search='') {
    const entry=entryFor(route);
    const url=new URL(entry==='screen'?'display.html':`${entry}/index.html`,root);
    url.search=search;
    url.hash=route;
    return url;
  }
  // Existing bookmarked root hashes still open the corresponding new entry.
  const route=location.hash.slice(1);
  if(document.body.dataset.entry==='portal'&&/^(explore|room(?:\/[^/]+)?|bookings|credit|login|screen|admin(?:\/[^/]+)?)$/.test(route)){
    location.replace(urlFor(route,location.search).href);
  }
  return {root,entryFor,entryAt,defaultRoute,urlFor};
})();
