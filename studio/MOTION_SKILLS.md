# WATAD TECH — motion skills and asset sources
Research snapshot: 2026-12-09. This is a curated source inventory, not a deployed dependency set. No existing renderer changes. GitHub stars indicate popularity, not guaranteed quality.

## Agent skills (priority)
- https://github.com/heygen-com/hyperframes — HTML/CSS/JS to MP4, seekable motion, agent skills; preferred renderer candidate (Apache-2.0).
- https://github.com/greensock/gsap-skills — official motion skills: timeline, easing, stagger, plugins, performance.
- https://github.com/iart-ai/motion-skills — specialist packs for kinetic typography, motion design, explainers and vertical reels.
- https://github.com/0xs4n4tg/papercut-explainer — paper texture, layered cutouts, vertical explainer recipes; Remotion dependency, reference only unless license and environment are validated.
- https://github.com/aijiduonadegou/Paper-Cut — image-led editorial collage workflow, HyperFrames, layer extraction and QA; inspect license and dependencies first.
- https://github.com/frankxai/awesome-motion-design-agent-skills — discovery index, not a renderer.

## Runtime candidates
- https://github.com/greensock/GSAP — timeline, transitions, easing, animation. Review GSAP license for the planned service.
- https://github.com/airbnb/lottie-web — render existing Lottie animations; does not supply a comprehensive animation catalog.
- https://github.com/danielgatis/rembg — subject cutouts from supplied photos; CPU feasibility and model license to be checked.

## Local asset candidates
- https://github.com/ira-design/ira-illustrations — composable people and illustrations.
- https://github.com/iconify/icon-sets — downloadable SVG icon collections; choose sets with suitable licenses.
- https://github.com/microsoft/fluentui-emoji — object and profession graphics, not actual photographs.
- https://github.com/microsoft/fluentui-emoji-animated — animated PNG elements.
- https://github.com/IBM/plex — IBM Plex Sans Arabic (OFL).
- https://github.com/google/fonts — Cairo, Tajawal, other Arabic font families; use selected families, not the entire repository.

## Art direction requirements for future integration
- Mixed-media editorial collage: real-photo cutouts, separately animated foreground/background, paper grain, strong typography, purposeful camera moves, transitions matched to narration.
- Build a local searchable asset catalog (tags, category, attribution, source, license, dimensions). For engineering students include people with helmets, construction drawings, laboratory tools, campus, calculators, technical diagrams. Illustration packs are not real-photo libraries; build a separate licensed photo collection, do not promise exhaustive coverage.
- Use Arabic RTL shaping with tested font families; avoid character-by-character splitting that breaks Arabic joins.
- Maintain automatic Fenrir narration. Keep existing production intact until replacement passes visual and audio QA.
- Test at least engineering, AI and unrelated topics, verify image relevance, text readability, motion and a real MP4 download.
- Review upstream licenses and pin versions before installing code. No new paid APIs or automatic execution of third-party installers.
