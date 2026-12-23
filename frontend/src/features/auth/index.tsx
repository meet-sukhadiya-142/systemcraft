import { Navigate, useLocation } from 'react-router';
import type { AppRoute } from '@/shared/route';
import { SignInPage } from './SignInPage';
import { SignUpPage } from './SignUpPage';

export { SignUpPage };

/** Old bookmarks of the access-code screen land on sign-in. */
function LegacyLogin() {
  const location = useLocation();
  return <Navigate to="/signin" replace state={location.state} />;
}

export const routes: AppRoute[] = [
  { path: '/signin', element: <SignInPage />, public: true },
  { path: '/signup', element: <SignUpPage />, public: true },
  { path: '/login', element: <LegacyLogin />, public: true },
];
