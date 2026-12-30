import { requireAdminAuth } from '@/lib/admin';
import { discoverModels, endpoints } from '@/app/admin/lib/openrouter-picker';
const SLUG = /^~?[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?::[a-zA-Z0-9][a-zA-Z0-9_-]*)?$/;
export const dynamic='force-dynamic';
export const maxDuration=20;
function failure(message:string,status=502){return Response.json({error:{message}},{status})}
export async function GET(request:Request){const denied=await requireAdminAuth(request);if(denied)return denied;const url=new URL(request.url);const id=url.searchParams.get('model');try{if(id!==null){if(!SLUG.test(id))return failure('Invalid model ID',400);return Response.json({endpoints:await endpoints(id)}, {headers:{'Cache-Control':'private, no-store'}})}const result=await discoverModels();return Response.json(result,{headers:{'Cache-Control':'private, no-store'}})}catch(error){return failure(error instanceof Error?error.message:'OpenRouter unavailable')}}
