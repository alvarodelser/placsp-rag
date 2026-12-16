// search-ui/src/guide/GuideButton.jsx — the «?» of the header: starts the tutorial for where the reader is
// (tutorials.js tutorialFor: the page, and what is open on it); ends the one running; opens Perfil › Guía y
// tutoriales where no tutorial fits.
import { CircleHelp } from '../icons.js'
import { useGuide } from './GuideContext.jsx'
import { tutorialById, tutorialFor } from './tutorials.js'

export default function GuideButton() {
  const g = useGuide()
  const id = g?.ready ? tutorialFor(g.ctx) : null
  const def = id && tutorialById(id)
  if (g?.active) {
    return (
      <button type="button" className="guide-btn on" aria-pressed="true" aria-label="Terminar el tutorial" title="Terminar el tutorial" onClick={g.stop}>
        <CircleHelp size={20} aria-hidden="true" />
      </button>
    )
  }
  if (!def) {
    return (
      <a className="guide-btn" href="#/cuenta/guia" aria-label="Guía y tutoriales" title="Guía y tutoriales">
        <CircleHelp size={20} aria-hidden="true" />
      </a>
    )
  }
  const label = `Tutorial: ${def.title}`
  return (
    <button type="button" className="guide-btn" aria-label={label} title={`${label} · todos en Perfil › Guía y tutoriales`} onClick={() => g.start(id)}>
      <CircleHelp size={20} aria-hidden="true" />
    </button>
  )
}
