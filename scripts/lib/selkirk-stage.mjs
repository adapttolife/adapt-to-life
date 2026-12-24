// scripts/lib/selkirk-stage.mjs — shared "Center Court" 3D hero component
// used at the top of both /selkirk and /selkirk-proposal.
import { icon } from "./icons.mjs";

export const STAGE_SOUND = "/audio/selkirk-stage.e3c49299.m4a";

export function selkirkStageHead({
  stageCssHref = "/css/selkirk-stage.css",
  stageJsSrc = "/js/selkirk-stage.js",
} = {}) {
  return `<link rel="stylesheet" href="${stageCssHref}">
<script type="importmap">{"imports":{"three":"/js/vendor/three-0.170.0/three.module.min.js"}}</script>
<link rel="modulepreload" href="/js/vendor/three-0.170.0/three.module.min.js">
<script type="module" src="${stageJsSrc}"></script>
<noscript><style>.sk-stage-poster,.sk-stage-copy{ opacity:1 !important; transform:none !important; }</style></noscript>`;
}

export function selkirkStageSection({ scrollHref = "#skgStart" } = {}) {
  return `<!-- ======================= TITLE SEQUENCE ======================= -->
<section class="sk-stage" data-stage data-sound="${STAGE_SOUND}" aria-label="Adapt To Life and Selkirk Sport">
  <canvas aria-hidden="true"></canvas>
  <div class="sk-stage-poster" aria-hidden="true">
    <img class="p-atl" src="/images/selkirk/stage/atl-primary-light.svg" alt="" width="638" height="216">
    <svg class="sk-x p-x" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path pathLength="1" d="M17 15 Q48 46 84 86"/><path pathLength="1" d="M83 14 Q52 47 15 85"/></svg>
    <img class="p-sel" src="/images/selkirk/stage/selkirk-lockup.svg" alt="" width="946" height="125">
  </div>
  <div class="sk-stage-copy">
    <p class="sk-stage-kicker">Adapt To Life <svg class="sk-x" viewBox="0 0 100 100" role="img" aria-label="and" focusable="false"><path pathLength="1" d="M17 15 Q48 46 84 86"/><path pathLength="1" d="M83 14 Q52 47 15 85"/></svg> Selkirk Sport</p>
    <a class="sk-stage-cue" href="${scrollHref}">${icon("caret", "bold")}<span>Scroll</span></a>
  </div>
</section>
<script>
  // If the title sequence hasn't started within 8 seconds (a slow or blocked
  // script), show the flat lockup instead of an empty dark screen.
  setTimeout(function () { var s = document.querySelector("[data-stage]"); if (s && !s.dataset.started) s.classList.add("is-fallback"); }, 8000);
</script>`;
}
