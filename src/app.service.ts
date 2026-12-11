import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  status() {
    return { service: 'colmado-nube', ok: true, time: Date.now() };
  }
}
