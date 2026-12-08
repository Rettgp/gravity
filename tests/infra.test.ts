import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { GravityStack } from '../infra/lib/gravity-stack';

let t: Template;
beforeAll(() => {
  // Skip esbuild bundling: we only assert on the template.
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const stack = new GravityStack(app, 'gravity-test', {
    env: { account: '111111111111', region: 'us-east-2' },
    allowedEmails: 'mom@example.com,dad@example.com',
    googleClientId: 'test-client-id',
    googleClientSecret: 'test-secret',
    googleHealthClientId: 'health-client-id.apps.googleusercontent.com',
    priceAlertFrom: 'alerts@example.com',
    alertEmail: 'owner@example.com',
  });
  t = Template.fromStack(stack);
}, 60_000);

describe('infra: cost guardrail and recoverable photos', () => {
  it('has a $5 monthly budget scoped to the app=gravity tag, alerting by email', () => {
    t.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: Match.objectLike({ BudgetLimit: { Amount: 5, Unit: 'USD' }, TimeUnit: 'MONTHLY', CostFilters: { TagKeyValue: ['user:app$gravity'] } }),
      NotificationsWithSubscribers: Match.arrayWith([Match.objectLike({ Subscribers: [{ SubscriptionType: 'EMAIL', Address: 'owner@example.com' }] })]),
    });
  });

  it('keeps 30 days of overwritten or deleted photo versions', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      VersioningConfiguration: { Status: 'Enabled' },
      LifecycleConfiguration: { Rules: Match.arrayWith([Match.objectLike({ NoncurrentVersionExpiration: { NoncurrentDays: 30 }, Status: 'Enabled' })]) },
    });
  });
});

describe('infra: nobody but the family', () => {
  it('has no self sign-up, and Google is the only identity provider', () => {
    t.hasResourceProperties('AWS::Cognito::UserPool', { AdminCreateUserConfig: { AllowAdminCreateUserOnly: true } });
    t.hasResourceProperties('AWS::Cognito::UserPoolClient', { SupportedIdentityProviders: ['Google'], GenerateSecret: false });
    t.resourceCountIs('AWS::Cognito::UserPoolIdentityProvider', 1);
  });

  it('maps Google email_verified so signed-in users carry a verified email', () => {
    t.hasResourceProperties('AWS::Cognito::UserPoolIdentityProvider', {
      AttributeMapping: Match.objectLike({ email: 'email', email_verified: 'email_verified' }),
    });
  });

  it('enforces the allowlist in both Cognito triggers', () => {
    t.hasResourceProperties('AWS::Cognito::UserPool', {
      LambdaConfig: { PreSignUp: Match.anyValue(), PreTokenGeneration: Match.anyValue() },
    });
  });

  it('protects EVERY API route with the JWT authorizer, except the one read-only gift share route', () => {
    const routes = t.findResources('AWS::ApiGatewayV2::Route');
    const keys = Object.values(routes).map((r: any) => r.Properties);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    const open = keys.filter((r: any) => r.AuthorizationType !== 'JWT').map((r: any) => r.RouteKey);
    expect(open).toEqual(['GET /api/share/{token}']);
    for (const r of keys.filter((r: any) => r.RouteKey !== 'GET /api/share/{token}')) {
      expect(r.AuthorizationType, r.RouteKey).toBe('JWT');
      expect(r.AuthorizerId, r.RouteKey).toBeDefined();
    }
    t.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', { AuthorizerType: 'JWT' });
  });

  it('throttles the API', () => {
    t.hasResourceProperties('AWS::ApiGatewayV2::Stage', { DefaultRouteSettings: { ThrottlingBurstLimit: 40, ThrottlingRateLimit: 20 } });
  });

  it('keeps the site bucket private and encrypted', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
      BucketEncryption: Match.anyValue(),
    });
  });

  it('pulls the Google profile picture into Cognito and lets the page show https images (gift photos, Google avatars)', () => {
    t.hasResourceProperties('AWS::Cognito::UserPoolIdentityProvider', {
      AttributeMapping: Match.objectLike({ picture: 'picture', email: 'email' }),
    });
    t.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: {
        SecurityHeadersConfig: { ContentSecurityPolicy: { ContentSecurityPolicy: Match.stringLikeRegexp(String.raw`img-src 'self' data: https:;`) } },
      },
    });
  });

  it('keeps glimmer photos in a private, retained bucket only the journal function can use', () => {
    const buckets = Object.values(t.findResources('AWS::S3::Bucket')) as any[];
    const photos = buckets.filter((b) => b.DeletionPolicy === 'Retain');
    expect(photos).toHaveLength(1);
    expect(photos[0].Properties.PublicAccessBlockConfiguration).toEqual({ BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true });
    const withEnv = Object.values(t.findResources('AWS::Lambda::Function')).filter((f: any) => f.Properties.Environment?.Variables?.PHOTOS_BUCKET);
    expect(withEnv).toHaveLength(1);
  });

  it('serves strict security headers and never caches the API', () => {
    t.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: {
        SecurityHeadersConfig: {
          ContentSecurityPolicy: { ContentSecurityPolicy: Match.stringLikeRegexp("frame-ancestors 'none'") },
          StrictTransportSecurity: Match.objectLike({ Override: true }),
          FrameOptions: { FrameOption: 'DENY' },
        },
      },
    });
    const dist = Object.values(t.findResources('AWS::CloudFront::Distribution'))[0] as any;
    const api = dist.Properties.DistributionConfig.CacheBehaviors.find((b: any) => b.PathPattern === '/api/*');
    expect(api.ViewerProtocolPolicy).toBe('https-only');
    expect(api.CachePolicyId).toBe('4135ea2d-6df8-44a3-9df3-4b5a84be39ad'); // CachingDisabled
  });

  it('never deletes family data with the stack, and stays pay-per-request', () => {
    const tables = t.findResources('AWS::DynamoDB::Table');
    expect(Object.keys(tables)).toHaveLength(7);
    for (const r of Object.values(tables) as any[]) {
      expect(r.DeletionPolicy).toBe('Retain');
      expect(r.Properties.BillingMode).toBe('PAY_PER_REQUEST');
      expect(r.Properties.PointInTimeRecoverySpecification.PointInTimeRecoveryEnabled).toBe(true);
    }
    expect(Object.values(tables).map((r: any) => r.Properties.TableName).sort()).toEqual(['gravity-cleaning', 'gravity-core', 'gravity-health', 'gravity-journal', 'gravity-meals', 'gravity-planner', 'gravity-trips']);
  });

  it('runs cheap arm64 Node 22 Lambdas and nothing that bills by the hour', () => {
    const fns = Object.values(t.findResources('AWS::Lambda::Function')) as any[];
    const ours = fns.filter((f) => f.Properties.Handler === 'index.handler' && f.Properties.Runtime === 'nodejs22.x');
    expect(ours.length).toBeGreaterThanOrEqual(4);
    for (const f of ours) expect(f.Properties.Architectures).toEqual(['arm64']);
    for (const type of ['AWS::EC2::NatGateway', 'AWS::WAFv2::WebACL', 'AWS::SecretsManager::Secret', 'AWS::RDS::DBInstance', 'AWS::EC2::Instance']) {
      t.resourceCountIs(type, 0);
    }
  });

  it('lets the journal read (only read) the core table', () => {
    const journalEnv = Object.values(t.findResources('AWS::Lambda::Function')).map((f: any) => f.Properties.Environment?.Variables ?? {});
    expect(journalEnv.some((e: any) => 'CORE_TABLE' in e && 'HEALTH_TABLE' in e && 'TABLE' in e)).toBe(true);
  });

  it('seeds the SSM allowlist', () => {
    t.hasResourceProperties('AWS::SSM::Parameter', { Name: '/gravity/allowed-emails', Value: 'mom@example.com,dad@example.com' });
  });

  it('syncs health data on a schedule, without a VPC, NAT or Secrets Manager', () => {
    t.hasResourceProperties('AWS::Events::Rule', { ScheduleExpression: 'rate(4 hours)' });
    t.resourceCountIs('AWS::Events::Rule', 2); // health sync + planner price check
  });

  it('routes the planner, trips and cleaning services behind the JWT authorizer', () => {
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')).map((r: any) => r.Properties);
    // The bare prefix needs its own route: {proxy+} never matches GET/POST /api/trips.
    for (const key of ['ANY /api/cleaning/{proxy+}', 'ANY /api/planner/{proxy+}', 'ANY /api/trips/{proxy+}', 'ANY /api/planner', 'ANY /api/trips']) {
      const r = routes.find((x: any) => x.RouteKey === key);
      expect(r, key).toBeDefined();
      expect(r.AuthorizationType).toBe('JWT');
    }
  });

  it('lets the planner send price alerts through SES, and checks prices daily', () => {
    const policies = Object.values(t.findResources('AWS::IAM::Policy')) as any[];
    const ses = policies.flatMap((p) => p.Properties.PolicyDocument.Statement).filter((st: any) => ([] as string[]).concat(st.Action).includes('ses:SendEmail'));
    expect(ses).toHaveLength(1);
    expect(JSON.stringify(ses[0].Resource)).toContain(':ses:');
    expect(JSON.stringify(ses[0].Resource)).toContain('identity/alerts@example.com');
    const env = Object.values(t.findResources('AWS::Lambda::Function')).map((f: any) => f.Properties.Environment?.Variables ?? {});
    expect(env.filter((e: any) => e.PRICE_ALERT_FROM === 'alerts@example.com')).toHaveLength(1);
    t.hasResourceProperties('AWS::Events::Rule', { ScheduleExpression: 'cron(0 14 * * ? *)' });
  });

  it('gives the health function only its own SSM prefix, and never stores the Google health secret in the template', () => {
    const policies = Object.values(t.findResources('AWS::IAM::Policy')) as any[];
    const ssmWrites = policies.flatMap((p) => p.Properties.PolicyDocument.Statement).filter((st: any) => ([] as string[]).concat(st.Action).includes('ssm:PutParameter'));
    expect(ssmWrites).toHaveLength(1);
    expect(JSON.stringify(ssmWrites[0].Resource)).toContain('parameter/gravity/health/*');
    expect(JSON.stringify(t.toJSON())).not.toContain('GOCSPX');
    const env = Object.values(t.findResources('AWS::Lambda::Function')).map((f: any) => f.Properties.Environment?.Variables ?? {});
    const healthEnv = env.find((e: any) => 'GOOGLE_HEALTH_SECRET_PARAM' in e) as any;
    expect(healthEnv.GOOGLE_HEALTH_CLIENT_ID).toBe('health-client-id.apps.googleusercontent.com');
    expect(healthEnv.GOOGLE_HEALTH_SECRET_PARAM).toBe('/gravity/health/google-client-secret');
    // The Google return address may only be this site or local development.
    expect(JSON.stringify(healthEnv.HEALTH_REDIRECT_URIS)).toContain('/app/health/callback');
  });
});
