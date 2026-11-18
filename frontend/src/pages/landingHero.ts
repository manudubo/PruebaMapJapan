/** Landing hero scroll parallax (was an inline script; script-src has no 'unsafe-inline'). */
const hero = document.getElementById('landing-hero');

if (hero) {
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduceMotion) {
    var ticking = false;
    var updateHeroScroll = function() {
      ticking = false;
      var rect = hero.getBoundingClientRect();
      var progress = Math.min(Math.max(-rect.top / Math.max(rect.height * 0.85, 1), 0), 1);
      hero.style.setProperty('--landing-image-shift', String(progress * 34) + 'px');
      hero.style.setProperty('--landing-image-scale', String(1.08 + progress * 0.04));
      hero.style.setProperty('--landing-copy-shift', String(progress * -18) + 'px');
      // No opacity fade of the copy (it was 1 - progress * 0.3): dimmed text dropped the tagline to 3.5:1 and the Sign up
      // button to 3.1:1 while the hero was still on screen (D-13). The copy keeps full opacity and only moves.
    };
    var requestHeroScrollUpdate = function() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateHeroScroll);
    };
    window.addEventListener('scroll', requestHeroScrollUpdate, { passive: true });
    window.addEventListener('resize', requestHeroScrollUpdate);
    updateHeroScroll();
  }
}
