import { AslPanel } from './components/AslPanel.tsx'
import { Logo } from './components/Logo.tsx'
import { usePreferences } from './lib/preferences.tsx'
import { Link, usePath } from './lib/router.tsx'
import { AnswerPage } from './pages/Answer.tsx'
import { HomePage } from './pages/Home.tsx'
import { HowPage } from './pages/How.tsx'
import { InvitePage } from './pages/Invite.tsx'
import { ManagePage } from './pages/Manage.tsx'
import { NotFoundPage } from './pages/NotFound.tsx'
import { ReviewPage } from './pages/Review.tsx'
import { StartPage } from './pages/Start.tsx'

function Screen({ path }: { path: string }) {
  const [, area = '', rest = ''] = path.split('/')
  if (area === '') return <HomePage />
  if (area === 'how') return <HowPage />
  if (area === 'start' && (rest === 'candidate' || rest === 'employer'))
    return <StartPage key={rest} startedBy={rest} />
  if (area === 'i' && rest) return <InvitePage key={rest} token={rest} />
  if (area === 'a' && rest) return <AnswerPage key={rest} token={rest} />
  if (area === 'm' && rest) return <ManagePage key={rest} token={rest} />
  if (area === 'r' && rest) return <ReviewPage key={rest} token={rest} />
  return <NotFoundPage />
}

export function App() {
  const path = usePath()
  const { config } = usePreferences()
  return (
    <>
      <a className="skip" href="#content">
        Skip to the content
      </a>
      <header>
        {config?.api === 'practice' ? (
          <p className="mode-bar">Practice mode. The signing and the English here are made up for testing.</p>
        ) : null}
        {config?.api === 'off' ? (
          <p className="mode-bar">The signing service is not connected yet, so videos cannot be read or made.</p>
        ) : null}
        <div className="site-header">
          <Link href="/" aria-label="EqualSay, start page">
            <Logo />
          </Link>
          <nav aria-label="Main">
            <Link href="/how">How it works</Link>
          </nav>
        </div>
      </header>
      <div id="content">
        <Screen path={path} />
      </div>
      <footer className="site-footer">
        <p>
          EqualSay reads and makes ASL with the Sign-Speak API. Automatic translation can be wrong, so the signer checks
          it first.
        </p>
        <Link href="/how">Privacy and limits</Link>
      </footer>
      <AslPanel />
    </>
  )
}
