// Entry of demos.html (npm run demos): the minidemo gallery, alone.
import React from 'react'
import { createRoot } from 'react-dom/client'
import DemoGallery from './DemoGallery.jsx'
import '../tokens.css'
import '../styles.css'
import './guide.css'
import './gallery.css'

createRoot(document.getElementById('root')).render(<React.StrictMode><DemoGallery /></React.StrictMode>)
