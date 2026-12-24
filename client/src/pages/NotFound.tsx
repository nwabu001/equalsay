import { useTitle } from '../lib/hooks.ts'
import { Link } from '../lib/router.tsx'

export function NotFoundPage() {
  useTitle('Page not found')
  return (
    <main className="page narrow center-page">
      <h1>There is no page here</h1>
      <p className="lead">The link may be cut short. Check that you copied all of it.</p>
      <Link className="button main" href="/">
        <span>Go to the start page</span>
      </Link>
    </main>
  )
}
