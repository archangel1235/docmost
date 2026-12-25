import { Module } from '@nestjs/common';
import { SpaceModule } from '../../core/space/space.module';
import { PageModule } from '../../core/page/page.module';
import { PageAccessModule } from '../../core/page/page-access/page-access.module';
import { FavoriteModule } from '../../core/favorite/favorite.module';
import { CaslModule } from '../../core/casl/casl.module';
import { CommunitySpacesController } from './community-spaces.controller';
import { CommunitySpacesRepository } from './community-spaces.repository';
import { CommunitySpacesService } from './community-spaces.service';

@Module({
  imports: [
    SpaceModule,
    PageModule,
    PageAccessModule,
    FavoriteModule,
    CaslModule,
  ],
  controllers: [CommunitySpacesController],
  providers: [CommunitySpacesRepository, CommunitySpacesService],
})
export class CommunitySpacesModule {}
