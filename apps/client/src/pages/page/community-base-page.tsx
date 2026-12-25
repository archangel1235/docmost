import { useParams } from "react-router-dom";
import { usePageQuery } from "@/features/page/queries/page-query";
import { DeletedPageBanner } from "@/features/page/trash/components/deleted-page-banner";
import Unavailable from "@/features/community/unavailable";

export default function CommunityBasePage() {
  const { pageId } = useParams();
  const { data: page } = usePageQuery({ pageId });
  if (page?.deletedAt) return <DeletedPageBanner slugId={page.slugId} />;
  return <Unavailable />;
}
