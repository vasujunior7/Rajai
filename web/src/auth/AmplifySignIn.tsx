import '@aws-amplify/ui-react/styles.layer.css';
import '../styles/authenticator.css';

import { Authenticator } from '@aws-amplify/ui-react';
import { I18n } from 'aws-amplify/utils';

import { Wordmark } from '../components/Wordmark';

// The words of the Authenticator, in the voice of the rest of the app.
I18n.putVocabulariesForLanguage('en', {
  'Sign In': 'Sign in',
  'Create Account': 'Create account',
  'Forgot your password?': 'Forgot your password?',
  'Reset Password': 'Reset password',
  'Send code': 'Send the code',
  'Back to Sign In': 'Back to sign in',
  'Confirm Sign Up': 'Check your email',
  'We Emailed You': 'Check your email',
  'Resend Code': 'Send the code again',
  'Enter your code': 'The 6 digits from the email',
  'Confirmation Code': 'Code',
});

// The pool signs a person in by email and requires a name, and the API shows
// that name on a job. The form does not say which addresses work: an open
// stage takes any, and a closed stage says so itself when it refuses one.
const formFields = {
  signIn: {
    username: { label: 'Email', placeholder: 'you@example.com', isRequired: true },
    password: { label: 'Password', placeholder: 'Your password', isRequired: true },
  },
  signUp: {
    name: { label: 'Your name', placeholder: 'What people on the board will see', isRequired: true, order: 1 },
    email: { label: 'Email', placeholder: 'you@example.com', isRequired: true, order: 2 },
    password: { label: 'Password', placeholder: '8 or more, with a number', isRequired: true, order: 3 },
    confirm_password: { label: 'Password again', placeholder: 'The same password', isRequired: true, order: 4 },
  },
  forgotPassword: {
    username: { label: 'Email', placeholder: 'you@example.com', isRequired: true },
  },
};

const components = {
  SignIn: {
    Header: () => <h1 className="rj-auth__title">Welcome back</h1>,
  },
  SignUp: {
    Header: () => (
      <>
        <h1 className="rj-auth__title">Join the board</h1>
        <p className="rj-auth__lead">It takes a minute. You can post a job as soon as you are in.</p>
      </>
    ),
  },
};

/** The sign-up, verify and sign-in screens, from the Amplify UI Authenticator. */
export default function AmplifySignIn() {
  return (
    <div className="rj-app">
      <main className="rj-signin">
        <header className="rj-signin__head">
          <Wordmark size="large" />
          <p className="rj-signin__tagline">Stay in your quilt. Someone is already going that way.</p>
          <p className="rj-signin__intro">Post a campus errand or earn a few rupees on a trip you’re already making.</p>
        </header>
        <Authenticator loginMechanisms={['email']} signUpAttributes={['name']} formFields={formFields} components={components} />
      </main>
    </div>
  );
}
