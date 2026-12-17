import {defineConfig} from '@playwright/test';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const root=process.env.WATAD_TEST_JOB_ROOT||mkdtempSync(join(tmpdir(),'watad-e2e-'));
const chromium=process.env.WATAD_CHROMIUM_PATH||'/usr/bin/chromium';
const port=Number(process.env.WATAD_TEST_PORT||3144);
export default defineConfig({
 testDir:'e2e',workers:1,timeout:480000,
 use:{baseURL:'http://127.0.0.1:'+port,browserName:'chromium',launchOptions:{executablePath:chromium,args:['--no-sandbox']},acceptDownloads:true},
 webServer:{command:'npm start -- --hostname 127.0.0.1 --port '+port,url:'http://127.0.0.1:'+port,reuseExistingServer:false,
  timeout:45000,env:{WATAD_MODE:'demo',WATAD_AUTH:'0',WATAD_JOB_ROOT:root,WATAD_CHROMIUM_PATH:chromium,NEXT_TELEMETRY_DISABLED:'1'}},
});
