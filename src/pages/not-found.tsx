import Link from "@/components/link";
import { Peep } from "@/components/peep";
import { Button } from "@/components/ui/cubby-ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-[40rem] flex-col items-center px-4 pt-[14vh] text-center">
      <Peep isBehindEdge look={[0, 1]} className="h-16" />
      {/* What it is looking over. */}
      <div className="h-1.5 w-56 rounded-full bg-foreground/85" />
      <h1 className="mt-10 text-display">Nothing to see here</h1>
      <p className="mt-4 max-w-[44ch] text-base text-muted-foreground">
        We have no page at this address. The link may be old, or it may be for a
        skill we haven’t found yet.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        <Button nativeButton={false} render={<Link href="/" />}>
          Search skills
        </Button>
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link href="/skills" />}
        >
          Browse categories
        </Button>
      </div>
    </div>
  );
}
