import type {NextConfig} from 'next';
const config: NextConfig={
  poweredByHeader:false,
  serverExternalPackages:['@remotion/renderer','@remotion/bundler','@apple/app-store-server-library'],
  // In production, provide the TSX entry and its source tree alongside the server.
  outputFileTracingIncludes:{'/api/jobs':['./remotion/**/*','./lib/agents/**/*']},
  async headers(){return [{source:'/:path*',headers:[{key:'X-Content-Type-Options',value:'nosniff'},{key:'Referrer-Policy',value:'same-origin'},{key:'X-Frame-Options',value:'DENY'}]}];},
};
export default config;
