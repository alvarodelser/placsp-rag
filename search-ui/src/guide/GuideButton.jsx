// search-ui/src/guide/GuideButton.jsx — the «?» of the header: Perfil › Guía y tutoriales.
import { CircleHelp } from '../icons.js'

export default function GuideButton() {
  return (
    <a className="guide-btn" href="#/cuenta/guia" aria-label="Guía y tutoriales" title="Guía y tutoriales">
      <CircleHelp size={20} aria-hidden="true" />
    </a>
  )
}
