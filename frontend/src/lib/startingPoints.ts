// Where a first design comes from. Onboarding step 2 and the New project dialog show the same two cards.
export type StartingPoint = "github" | "scratch";

export type StartingPointOption = {
  value: StartingPoint;
  title: string;
  image: string;
  description: string;
};

export const STARTING_POINTS: ReadonlyArray<StartingPointOption> = [
  { value: "github", title: "Import from GitHub", image: "/onboarding/github.svg", description: "Pick a repository and map its services and dependencies onto the canvas." },
  { value: "scratch", title: "Start from scratch", image: "/onboarding/scratch.svg", description: "Begin with an empty canvas and add each component yourself." },
];
