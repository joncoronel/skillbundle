import type { PageMeta } from "~/lib/page-head";
import { SignUpForm } from "@/components/auth/sign-up-form";

export const metadata: PageMeta = {
  title: "Sign Up",
};

export default function SignUpPage() {
  return <SignUpForm />;
}
