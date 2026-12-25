import { Module } from '@nestjs/common';
import { PageModule } from '../../core/page/page.module';
import { SpaceModule } from '../../core/space/space.module';
import { SearchModule } from '../../core/search/search.module';
import { PageAccessModule } from '../../core/page/page-access/page-access.module';
import { CaslModule } from '../../core/casl/casl.module';
import {
  CommunityApiController,
  CommunityApiKeyGuard,
  CommunityApiManagementController,
} from './community-api.controller';
import { CommunityApiKeys } from './community-api.keys';
import { CommunityApiMcp } from './community-api.mcp';
import { CommunityApiService } from './community-api.service';

@Module({
  imports: [
    PageModule,
    SpaceModule,
    SearchModule,
    PageAccessModule,
    CaslModule,
  ],
  controllers: [CommunityApiController, CommunityApiManagementController],
  providers: [
    CommunityApiKeys,
    CommunityApiKeyGuard,
    CommunityApiService,
    CommunityApiMcp,
  ],
})
export class CommunityApiModule {}
