import type { PageMeta } from "~/lib/page-head";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata: PageMeta = {
  title: "Sign In",
};

export default function SignInPage() {
  return <SignInForm />;
}
