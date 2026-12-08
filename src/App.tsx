import { useCallback, useEffect, useState } from 'react'
import { BootScreen } from './components/BootScreen'
import { CommandPalette } from './components/CommandPalette'
import { ProjectModal } from './components/ProjectModal'
import { ThreadStory } from './components/ThreadStory'
import { clientProjects, projects, type Project } from './data'
import { useReducedMotion } from './hooks'
import { useTheme } from './hooks/useTheme'
import './styles.css'
import './project-preview.css'
import './ui-overrides.css'
import './collapse.css'
import './echo-sections.css'
import './mobile-fixes.css'
import './fullscreen.css'
import './theme-redesign.css'

function App() {
  const reducedMotion = useReducedMotion()
  const { theme, toggleTheme } = useTheme()

  const [booted, setBooted] = useState(() => {
    try {
      return window.sessionStorage.getItem('akif-system-initialized') === '1'
    } catch {
      return false
    }
  })

  const [bootMounted, setBootMounted] = useState(() => !booted)
  const [commandOpen, setCommandOpen] = useState(false)
  const [selectedProject, setSelectedProject] = useState<Project | null>(() => {
    const hash = window.location.hash
    if (hash.startsWith('#project=')) {
      const id = hash.replace('#project=', '')
      return [...projects, ...clientProjects].find((p) => p.id === id) ?? null
    }
    return null
  })

  const handleSelectProject = useCallback((project: Project | null) => {
    setSelectedProject(project)
    if (project) {
      window.history.replaceState(null, '', `#project=${project.id}`)
    } else if (window.location.hash.startsWith('#project=')) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  const finishBoot = useCallback(() => {
    try {
      window.sessionStorage.setItem('akif-system-initialized', '1')
    } catch {
      // Continue normally when storage is unavailable.
    }
    setBooted(true)
  }, [])

  const unmountBoot = useCallback(() => setBootMounted(false), [])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setCommandOpen((value) => !value)
      }
      if (event.key === 'Escape') {
        handleSelectProject(null)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [handleSelectProject])

  return (
    <>
      {bootMounted && <BootScreen onReveal={finishBoot} onComplete={unmountBoot} reducedMotion={reducedMotion} />}
      <ThreadStory
        booted={booted}
        reducedMotion={reducedMotion}
        onSelectProject={handleSelectProject}
        onOpenCommand={() => setCommandOpen(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onSelectProject={handleSelectProject}
      />
      <ProjectModal
        project={selectedProject}
        onClose={() => handleSelectProject(null)}
        onSelect={handleSelectProject}
      />
    </>
  )
}

export default App
