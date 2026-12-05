/*
 * Shared links from before the landing page existed point at "/" with the
 * portfolio in the hash (#p=VTI:60,BND:40&b=SPY...) or the query. Forward those
 * to the app before anything paints. Plain landing anchors (#how) stay put.
 */
(function () {
  var l = window.location;
  var state = /(^|[#?&])(p|b|r|from|to|i|m|rf|tc|cov|cap)=/;
  if (state.test(l.hash) || state.test(l.search)) {
    l.replace('/app/' + l.search + l.hash);
  }
})();
