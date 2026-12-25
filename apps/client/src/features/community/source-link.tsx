import { Anchor } from "@mantine/core";
import { COMMUNITY_SOURCE } from "./integration-service";

export function CommunitySourceLink() {
  return (
    <Anchor
      href={COMMUNITY_SOURCE}
      target="_blank"
      rel="noopener noreferrer"
      size="sm"
    >
      Community fork source (AGPL)
    </Anchor>
  );
}
