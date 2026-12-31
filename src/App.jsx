import { BrowserRouter as Router, Routes, Route, useLocation, useNavigationType } from 'react-router-dom'
import { useEffect } from 'react'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import Home from './pages/Home'
import PrayerTimes from './pages/PrayerTimes'
import Gallery from './pages/Gallery'
import Newsletter from './pages/Newsletter'
import Contact from './pages/Contact'
import Admin from './pages/Admin'
import NotFound from './pages/NotFound'
import { ColorProvider, useColors } from './contexts/ColorContext'
import { FontProvider, useFonts } from './contexts/FontContext'
import { GradientProvider, useGradient } from './contexts/GradientContext'
import HolidayElementManager from './components/HolidayElementManager'
import UrgentPopup from './components/UrgentPopup'
import InstallPrompt from './components/InstallPrompt'
import PWAStatus from './components/PWAStatus'
import NotificationPermission from './components/NotificationPermission'

// New pages start at the top; Back/Forward keeps the browser's own position
function ScrollToTop() {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()

  useEffect(() => {
    if (navigationType !== 'POP') window.scrollTo(0, 0)
  }, [pathname])

  return null
}

function AppContent() {
  const { colorsLoaded } = useColors()
  const { fontsLoaded } = useFonts()
  const { gradientLoaded } = useGradient()

  useEffect(() => {
    // Capture beforeinstallprompt event globally and store it
    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault()
      window.deferredPrompt = e
      console.log('🎉 beforeinstallprompt captured globally')
    }
    
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    
    // Force HTTPS redirect
    if (window.location.protocol === 'http:' && window.location.hostname !== 'localhost') {
      window.location.href = window.location.href.replace('http:', 'https:')
      return
    }
    
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    }

    // Initialize Netlify Identity
    if (window.netlifyIdentity) {
      window.netlifyIdentity.init()
    }
  }, [])

  // Show loading spinner until colors, fonts, and gradient are loaded
  if (!colorsLoaded || !fontsLoaded || !gradientLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="spinner"></div>
      </div>
    )
  }

  const isProduction = window.location.protocol === 'https:';

  return (
    <Router>
      <ScrollToTop />
      <div className="min-h-screen flex flex-col">
        {isProduction && <PWAStatus />}
        {isProduction && <InstallPrompt />}
        <NotificationPermission />
        <UrgentPopup />
        <HolidayElementManager />
        <Navbar />
        <main className="flex-grow">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/prayer-times" element={<PrayerTimes />} />
            <Route path="/gallery" element={<Gallery />} />
            <Route path="/newsletter" element={<Newsletter />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/admin/*" element={<Admin />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
        <Footer />
      </div>
    </Router>
  )
}

function App() {
  return (
    <ColorProvider>
      <FontProvider>
        <GradientProvider>
          <AppContent />
        </GradientProvider>
      </FontProvider>
    </ColorProvider>
  )
}

export default App
