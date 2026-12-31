import { Module } from '@nestjs/common';
import { PageModule } from '../../core/page/page.module';
import { SpaceModule } from '../../core/space/space.module';
import { SearchModule } from '../../core/search/search.module';
import { PageAccessModule } from '../../core/page/page-access/page-access.module';
import { CaslModule } from '../../core/casl/casl.module';
import { TokenModule } from '../../core/auth/token.module';
import {
  CommunityApiController,
  CommunityApiKeyGuard,
  CommunityApiManagementController,
} from './community-api.controller';
import { CommunityApiKeys } from './community-api.keys';
import { CommunityApiMcp } from './community-api.mcp';
import { CommunityApiService } from './community-api.service';
import { CommunityMcpOAuthController } from './community-mcp-oauth.controller';
import { CommunityMcpOAuthService } from './community-mcp-oauth.service';

@Module({
  imports: [
    PageModule,
    SpaceModule,
    SearchModule,
    PageAccessModule,
    CaslModule,
    TokenModule,
  ],
  controllers: [CommunityApiController, CommunityApiManagementController, CommunityMcpOAuthController],
  providers: [
    CommunityApiKeys,
    CommunityApiKeyGuard,
    CommunityApiService,
    CommunityApiMcp,
    CommunityMcpOAuthService,
  ],
})
export class CommunityApiModule {}
