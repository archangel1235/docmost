import { Injectable } from '@nestjs/common';
import { Server, Socket } from 'socket.io';

@Injectable()
export class BaseRealtimeBridge {
  setServer(_server: Server): void {}

  isBaseEvent(_data: any): boolean {
    return false;
  }

  async handleInbound(_client: Socket, _data: any): Promise<void> {}

  async handleDisconnect(_client: Socket): Promise<void> {}

  async removeUsersFromSpaceBases(
    _userIds: string[],
    _spaceId: string,
  ): Promise<void> {}

  async removeSubscribersWithoutAccess(_pageIds: string[]): Promise<void> {}

  async removeSpaceSubscribersWithoutAccess(_spaceId: string): Promise<void> {}
}
