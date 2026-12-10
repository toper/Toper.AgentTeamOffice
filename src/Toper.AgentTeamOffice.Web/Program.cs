using Toper.AgentTeamOffice.Web;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton(OfficeOptions.FromConfiguration(builder.Configuration));
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddHealthChecks();

var app = builder.Build();

app.MapHealthChecks("/healthz");

app.Run();

public partial class Program;
