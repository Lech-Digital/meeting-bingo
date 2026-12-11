using System.Reflection;
using System.Threading.RateLimiting;
using Bingo.Api.Purchases;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<GooglePlayOptions>(builder.Configuration.GetSection(GooglePlayOptions.Section));
builder.Services.Configure<FirebaseOptions>(builder.Configuration.GetSection(FirebaseOptions.Section));
builder.Services.AddSingleton<FirestoreProvider>();
builder.Services.AddSingleton<IPlayVerifier, GooglePlayVerifier>();
builder.Services.AddScoped<PurchaseBook>();
builder.Services.Configure<RefundOptions>(builder.Configuration.GetSection(RefundOptions.Section));
builder.Services.AddScoped<Refunds>();
builder.Services.AddHostedService<RefundWatcher>();

// Firebase Auth ID tokens (Google sign-in and guests alike): RS256, signed by Google's securetoken keys, published
// at https://securetoken.google.com/<project>/.well-known/openid-configuration.
var projectId = builder.Configuration[$"{FirebaseOptions.Section}:ProjectId"] ?? new FirebaseOptions().ProjectId;
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false;
        o.Authority = $"https://securetoken.google.com/{projectId}";
        o.TokenValidationParameters.ValidIssuer = $"https://securetoken.google.com/{projectId}";
        o.TokenValidationParameters.ValidAudience = projectId;
        o.TokenValidationParameters.NameClaimType = "sub";
    });
builder.Services.AddAuthorization();

// The web app (hosting on Firebase, and the Android app, which shows the same origin) calls this API from the browser:
// GET /health before it offers a purchase, POST /purchases/verify after one.
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(origins)
    .WithMethods("GET", "POST")
    .WithHeaders("Authorization", "Content-Type")));

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    // A purchase is checked once, then on app starts until it is recorded: a few an hour per account is plenty.
    o.AddPolicy("verify", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.User.Identity?.Name ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromHours(1) }));
});

builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    // Caddy on the shared edge network is the only way in: only its network may say who the caller is.
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    foreach (var network in builder.Configuration.GetSection("ForwardedHeaders:KnownNetworks").Get<string[]>() ?? [])
    {
        o.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(network));
    }
});

var app = builder.Build();

app.UseForwardedHeaders();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

var version = Assembly.GetExecutingAssembly().GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "0.0.0";

// For the deploy and the uptime check: the version carries the commit. 503 while a credential is missing.
app.MapGet("/health", (Microsoft.Extensions.Options.IOptions<GooglePlayOptions> play, Microsoft.Extensions.Options.IOptions<FirebaseOptions> firebase) =>
{
    if (!firebase.Value.Configured)
    {
        return Results.Json(new HealthDto("firestore-not-configured", version), statusCode: StatusCodes.Status503ServiceUnavailable);
    }

    return string.IsNullOrWhiteSpace(play.Value.CredentialsJson)
        ? Results.Json(new HealthDto("play-not-configured", version), statusCode: StatusCodes.Status503ServiceUnavailable)
        : Results.Ok(new HealthDto("ok", version));
}).AllowAnonymous();

app.MapPost("/purchases/verify", async (VerifyPurchaseRequest request, HttpContext http, PurchaseBook book, CancellationToken ct) =>
{
    var uid = http.User.FindFirst("sub")?.Value ?? "";
    var result = await book.VerifyAsync(uid, request, ct);
    return result.Outcome switch
    {
        VerifyOutcome.Granted => Results.Ok(new VerifyPurchaseResponse(result.Entitlements)),
        VerifyOutcome.Invalid => Error(StatusCodes.Status400BadRequest, "invalid"),
        VerifyOutcome.NotYourNickname => Error(StatusCodes.Status403Forbidden, "not-your-nickname"),
        VerifyOutcome.TooManyAccounts => Error(StatusCodes.Status403Forbidden, "too-many-accounts"),
        VerifyOutcome.UnknownPurchase => Error(StatusCodes.Status404NotFound, "unknown-purchase"),
        VerifyOutcome.NotPurchased => Error(StatusCodes.Status409Conflict, "not-purchased"),
        _ => Error(StatusCodes.Status503ServiceUnavailable, "unavailable"),
    };
}).RequireAuthorization().RequireRateLimiting("verify");

await app.RunAsync();

static IResult Error(int status, string code) => Results.Json(new ErrorDto(code), statusCode: status);

internal sealed record HealthDto(string Status, string Version);

internal sealed record ErrorDto(string Error);

/// <summary>For the tests' WebApplicationFactory.</summary>
public partial class Program;
