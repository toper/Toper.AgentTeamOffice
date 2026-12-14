using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Toper.AgentTeamOffice.Web.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddUserCharacter : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Character",
                table: "Users",
                type: "TEXT",
                maxLength: 32,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Character",
                table: "Users");
        }
    }
}
